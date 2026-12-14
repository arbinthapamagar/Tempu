import mongoose from 'mongoose';
import { Trip } from '../models/trip.model.js';
import { Bid } from '../models/bid.model.js';
import { Driver } from '../models/driver.model.js';
import { User } from '../models/user.model.js';
import { Transaction } from '../models/transaction.model.js';
import { Notification } from '../models/notification.model.js';
import { Pricing } from '../models/pricing.model.js';
import { tiersFor, compatibleTypes, metresBetween } from '../config/dispatch.js';
import { computeStandardFare, MAX_TRIP_KM } from '../utils/fareCalc.js';
import { customerCancelStanding, driverCancelStanding, surgeForPickup } from '../utils/standingService.js';
import { blockMessage } from '../utils/cancelPolicy.js';
import { computeRideFee, rideFeeNote, driverNet } from '../utils/rideFee.js';
import { apiError } from '../utils/apiError.js';
import { apiResponse } from '../utils/apiResponse.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { supportsTransactions } from '../utils/transactions.js';
import { canTransition, startSource, arrivalChange } from '../utils/tripFlow.js';

import { roadKm } from '../utils/roadDistance.js';

const MIN_TRIP_METRES = 300;

const createTrip = asyncHandler(async (req, res) => {
    const { vehicleType, offeredPrice, paymentMethod, pickup, dropoff, duration } = req.body;

    if (!vehicleType || !offeredPrice || !pickup || !dropoff) {
        throw new apiError(400, 'vehicleType, offeredPrice, pickup, and dropoff are required');
    }
    if (!pickup.address || !pickup.location?.coordinates) {
        throw new apiError(400, 'Pickup address and coordinates are required');
    }
    if (!dropoff.address || !dropoff.location?.coordinates) {
        throw new apiError(400, 'Dropoff address and coordinates are required');
    }

    // Pickup and destination must be a real trip apart (> 300 m).
    const metres = metresBetween(pickup.location.coordinates, dropoff.location.coordinates);
    if (metres < MIN_TRIP_METRES) {
        throw new apiError(400, 'Your destination and current point must be more than 300 m apart.');
    }
    // Thousands of km apart means a wrong pickup point, not a ride - say so
    // instead of quoting a fare in the tens of thousands.
    if (metres / 1000 > MAX_TRIP_KM) {
        throw new apiError(400, `Pickup and drop-off are ${Math.round(metres / 1000)} km apart. Tempu rides are within the city, so check your pickup location.`);
    }

    // Fare and trip km use the road distance A -> B (same cached value as the quote).
    const road = await roadKm(pickup.location.coordinates, dropoff.location.coordinates);

    // Cancelled too many accepted rides lately -> short block.
    const standing = await customerCancelStanding(req.user._id);
    if (standing.blocked) throw new apiError(403, blockMessage(standing, 'customer'));

    // Bid floor: the offer must be at least the standard fare from Pricing Control
    // (night rate in Nepal time, rain boost and the demand zone at the pickup).
    const pricing = await Pricing.findOne({ key: 'global' });
    if (pricing) {
        const [lng0, lat0] = pickup.location.coordinates.map(Number);
        const surge = await surgeForPickup({ lat: lat0, lng: lng0 });
        const standard = computeStandardFare(pricing, { vehicleType, distanceKm: road.km, surge });
        if (standard && parseFloat(offeredPrice) < standard) {
            throw new apiError(400, `Your bid must be at least NPR ${standard} (the standard fare). You can offer more, not less.`);
        }
    }

    if (paymentMethod === 'wallet') {
        const user = await User.findById(req.user._id).select('walletBalance');
        if (user.walletBalance < offeredPrice) {
            throw new apiError(400, 'Insufficient wallet balance');
        }
    }

    const activeTrip = await Trip.findOne({
        userId: req.user._id,
        status: { $in: ['pending', 'accepted', 'arriving', 'started'] },
    });
    if (activeTrip) throw new apiError(400, 'You already have an active trip');

    const trip = await Trip.create({
        userId: req.user._id,
        vehicleType,
        offeredPrice: parseFloat(offeredPrice),
        paymentMethod: paymentMethod || 'cash',
        pickup,
        dropoff,
        // A-to-B km, so drivers can see the trip length and Rs per km.
        // Worked out here, not taken from the app, so it can't be faked.
        distance: road.km,
        duration: duration || null,
    });

    const compatibleDriverTypes = compatibleTypes(vehicleType);

    // Tier-1 (closest ring) drivers get the first notification. As the trip
    // ages, getNearbyTrips widens the visible ring automatically (poll-based),
    // so we only need to push the immediate notification to the nearest ring.
    const tier1Radius = tiersFor(vehicleType)[0];

    const nearbyDrivers = await Driver.find({
        isOnline: true,
        isOnRide: false,
        status: 'approved',
        vehicleType: { $in: compatibleDriverTypes },
        currentLocation: {
            $near: {
                $geometry: { type: 'Point', coordinates: pickup.location.coordinates },
                $maxDistance: tier1Radius,
            },
        },
    }).select('_id').limit(20);

    if (nearbyDrivers.length > 0) {
        const notifs = nearbyDrivers.map(d => ({
            driverId: d._id,
            title: 'New Trip Request',
            body: `${pickup.address} → ${dropoff.address} | NPR ${offeredPrice}`,
            type: 'trip_request',
            refId: trip._id,
        }));
        await Notification.insertMany(notifs);
    }

    return res.status(201).json(new apiResponse(201, trip, 'Trip created'));
});

const getTripById = asyncHandler(async (req, res) => {
    const trip = await Trip.findById(req.params.id)
        .populate('userId', 'name phone avatarUrl rating')
        .populate({
            path: 'driverId',
            select: 'vehicleType vehiclePlate vehicleModel vehicleColor rating currentLocation userId',
            populate: { path: 'userId', select: 'name phone avatarUrl' },
        });
    if (!trip) throw new apiError(404, 'Trip not found');

    const isRider = trip.userId._id.toString() === req.user._id.toString();
    const driver = await Driver.findOne({ userId: req.user._id });
    const isDriver = driver && trip.driverId?._id?.toString() === driver._id.toString();

    if (!isRider && !isDriver) throw new apiError(403, 'You are not authorized to view this trip');

    return res.status(200).json(new apiResponse(200, trip, 'Trip fetched'));
});

const cancelTrip = asyncHandler(async (req, res) => {
    const { reason } = req.body;

    const trip = await Trip.findOne({ _id: req.params.id, userId: req.user._id });
    if (!trip) throw new apiError(404, 'Trip not found');
    if (['completed', 'cancelled'].includes(trip.status)) {
        throw new apiError(400, 'Trip cannot be cancelled');
    }
    if (trip.status === 'started') {
        throw new apiError(400, 'Cannot cancel a trip that is in progress');
    }

    trip.status = 'cancelled';
    trip.cancelledBy = 'rider';
    trip.cancelReason = reason || null;
    trip.cancelledAt = new Date();
    await trip.save();

    await Bid.updateMany({ tripId: trip._id, status: 'pending' }, { status: 'expired' });

    if (trip.driverId) {
        await Driver.findByIdAndUpdate(trip.driverId, { isOnRide: false });
        await Notification.create({
            driverId: trip.driverId,
            title: 'Trip Cancelled',
            body: `Rider cancelled the trip from ${trip.pickup.address}`,
            type: 'trip_cancelled',
            refId: trip._id,
        });
    }

    // Tell the app how close the customer is to a cancellation block.
    const standing = await customerCancelStanding(req.user._id);
    return res.status(200).json(new apiResponse(200, { ...trip.toObject(), standing }, 'Trip cancelled'));
});

// Driver backs out of an accepted ride (before it starts). Counts toward the
// cancellation block.
const cancelTripByDriver = asyncHandler(async (req, res) => {
    const { reason } = req.body || {};
    const driver = req.driver;
    const trip = await Trip.findOne({ _id: req.params.id, driverId: driver._id });
    if (!trip) throw new apiError(404, 'Trip not found');
    if (!['accepted', 'arriving'].includes(trip.status)) {
        throw new apiError(400, trip.status === 'started' ? 'The trip has started. Complete it instead.' : 'This trip cannot be cancelled');
    }

    trip.status = 'cancelled';
    trip.cancelledBy = 'driver';
    trip.cancelReason = reason || null;
    trip.cancelledAt = new Date();
    await trip.save();

    await Driver.findByIdAndUpdate(driver._id, { isOnRide: false, $inc: { cancelledRides: 1 } });
    await Notification.create({
        userId: trip.userId,
        title: 'Driver cancelled',
        body: 'Your driver cancelled the ride. Please request again.',
        type: 'trip_cancelled',
        refId: trip._id,
    });

    const standing = await driverCancelStanding(driver._id);
    if (standing.blocked) await Driver.findByIdAndUpdate(driver._id, { isOnline: false });
    return res.status(200).json(new apiResponse(200, { trip, standing }, 'Ride cancelled'));
});

const updateTripStatusByDriver = asyncHandler(async (req, res) => {
    const { status, source } = req.body;
    if (!status) throw new apiError(400, 'Status is required');

    const driver = req.driver;
    const trip = await Trip.findOne({ _id: req.params.id, driverId: driver._id });
    if (!trip) throw new apiError(404, 'Trip not found');

    // Idempotency guard - prevent double-processing if same status re-submitted
    if (trip.status === status) {
        return res.status(200).json(new apiResponse(200, trip, 'Trip status already set'));
    }

    if (!canTransition(trip.status, status)) {
        throw new apiError(400, `Cannot transition from "${trip.status}" to "${status}"`);
    }

    trip.status = status;

    if (status === 'arriving') {
        await Notification.create({
            userId: trip.userId,
            title: 'Driver Arriving',
            body: 'Your driver is on the way to pick you up',
            type: 'driver_arriving',
            refId: trip._id,
        });
    }

    if (status === 'started') {
        trip.startedAt = new Date();
        trip.startedBy = startSource(source);
        await Notification.create({
            userId: trip.userId,
            title: 'Trip Started',
            body: 'Your trip has started',
            type: 'trip_started',
            refId: trip._id,
        });
    }

    if (status === 'completed') {
        // Atlas (replica set) runs this in a transaction; a standalone local
        // mongod can't, so it runs the same writes without a session. The
        // wallet debit goes first and is itself atomic, so a short balance
        // aborts before anything else is written in either mode.
        const session = (await supportsTransactions()) ? await mongoose.startSession() : null;
        session?.startTransaction();
        // Without a transaction, undo our own writes if a later step fails.
        let claimed = false;
        let debited = 0;
        try {
            // Claim the transition so two concurrent "complete" taps can't both
            // pay out / debit the wallet (matters most without a transaction).
            const claim = await Trip.updateOne(
                { _id: trip._id, status: 'started' },
                { $set: { status: 'completed' } },
                { session },
            );
            if (!claim.modifiedCount) throw new apiError(409, 'Trip is already completed or not in progress');
            claimed = true;
            trip.completedAt = new Date();
            driver.isOnRide = false;
            driver.totalRides += 1;

            const finalPrice = trip.finalPrice || trip.offeredPrice;
            // Tempu fee: driverFee.percent (default 5%) of the agreed price.
            const pricingDoc = await Pricing.findOne({ key: 'global' }).select('driverFee').lean();
            const platformFee = computeRideFee(finalPrice, driver.totalRides, pricingDoc?.driverFee);
            // The commission is collected from the driver's prepaid top-up
            // balance (inDrive-style), NOT netted from the fare — so the driver
            // keeps the full agreed price they earned this ride.
            const driverEarning = parseFloat(finalPrice.toFixed(2));

            trip.platformFee = platformFee;
            trip.driverNet = driverNet(finalPrice, platformFee);
            trip.paymentStatus = trip.paymentMethod === 'wallet' ? 'paid' : 'pending';
            trip.finalPrice = finalPrice;

            if (trip.paymentMethod === 'wallet') {
                const updated = await User.findOneAndUpdate(
                    { _id: trip.userId, walletBalance: { $gte: finalPrice } },
                    { $inc: { walletBalance: -finalPrice } },
                    { new: true, session }
                );
                if (!updated) throw new apiError(400, 'Insufficient wallet balance to complete trip');
                debited = finalPrice;
            }

            await Transaction.create(
                [
                    { userId: trip.userId, tripId: trip._id, amount: finalPrice, type: 'trip_payment', method: trip.paymentMethod, status: 'completed' },
                    { driverId: driver._id, tripId: trip._id, amount: driverEarning, type: 'trip_earning', method: trip.paymentMethod, status: 'completed' },
                    { driverId: driver._id, tripId: trip._id, amount: platformFee, type: 'platform_fee', method: trip.paymentMethod, status: 'completed', note: rideFeeNote(finalPrice, driver.totalRides, pricingDoc?.driverFee) },
                ],
                // Mongoose 9 refuses a multi-doc create() with a session unless
                // ordered — this threw on every trip completion.
                { session, ordered: true }
            );

            driver.earnings = parseFloat((driver.earnings + driverEarning).toFixed(2));
            // Only fares the platform actually holds (paid from the rider's
            // wallet) become withdrawable. On a cash trip the driver already
            // has the money in hand; crediting it here let them cash out the
            // same fare a second time.
            if (trip.paymentMethod === 'wallet') {
                driver.walletBalance = parseFloat(((driver.walletBalance || 0) + driverEarning).toFixed(2));
            }
            // Debit the fee from the driver's prepaid top-up balance. May go
            // negative — the driver then has to top up to keep a healthy balance.
            driver.topupBalance = parseFloat(((driver.topupBalance || 0) - platformFee).toFixed(2));


            await Notification.create(
                [
                    {
                        userId: trip.userId,
                        title: 'Trip Completed',
                        body: `Trip completed. Total: NPR ${finalPrice}`,
                        type: 'trip_completed',
                        refId: trip._id,
                    },
                ],
                { session, ordered: true }
            );

            await driver.save({ session });
            await trip.save({ session });

            await session?.commitTransaction();
        } catch (err) {
            if (session) {
                await session.abortTransaction();
            } else {
                if (debited) await User.updateOne({ _id: trip.userId }, { $inc: { walletBalance: debited } }).catch(() => {});
                // ordered create() may have inserted some rows before failing;
                // the claim guarantees no other completion of this trip exists.
                if (claimed) await Transaction.deleteMany({ tripId: trip._id, type: { $in: ['trip_payment', 'trip_earning', 'platform_fee'] } }).catch(() => {});
                if (claimed) await Trip.updateOne({ _id: trip._id }, { $set: { status: 'started' } }).catch(() => {});
            }
            throw err;
        } finally {
            session?.endSession();
        }

        return res.status(200).json(new apiResponse(200, trip, 'Trip status updated'));
    }

    await driver.save();
    await trip.save();
    return res.status(200).json(new apiResponse(200, trip, 'Trip status updated'));
});

// Driver reached the pickup. Called by the "I've arrived" button and by the
// driver app's location watch, so it must be safe to call more than once.
const markTripArrived = asyncHandler(async (req, res) => {
    const trip = await Trip.findOne({ _id: req.params.id, driverId: req.driver._id });
    if (!trip) throw new apiError(404, 'Trip not found');

    const change = arrivalChange(trip);
    if (!change.ok) throw new apiError(400, `Cannot mark arrived while trip is "${trip.status}"`);
    if (change.already) {
        return res.status(200).json(new apiResponse(200, trip, 'Already marked arrived'));
    }

    // Claim it atomically so a button tap and the location watch arriving at
    // the same moment send the rider one notification, not two.
    const claimed = await Trip.findOneAndUpdate(
        { _id: trip._id, status: { $in: ['accepted', 'arriving'] }, arrivedAt: null },
        { $set: { arrivedAt: new Date(), status: 'arriving' } },
        { new: true }
    );
    if (!claimed) {
        const current = await Trip.findById(trip._id);
        return res.status(200).json(new apiResponse(200, current, 'Already marked arrived'));
    }

    await Notification.create({
        userId: claimed.userId,
        title: 'Driver Arrived',
        body: 'Your driver has arrived at the pickup point',
        type: 'driver_arrived',
        refId: claimed._id,
    });

    return res.status(200).json(new apiResponse(200, claimed, 'Driver arrived'));
});

const getNearbyDrivers = asyncHandler(async (req, res) => {
    const { longitude, latitude, vehicleType, maxDistance = 5000 } = req.query;
    if (!longitude || !latitude) throw new apiError(400, 'Longitude and latitude are required');

    const lng = parseFloat(longitude);
    const lat = parseFloat(latitude);
    if (isNaN(lng) || isNaN(lat)) throw new apiError(400, 'Invalid coordinates');
    const dist = Math.min(parseInt(maxDistance) || 5000, 50000); // cap at 50km

    const filter = {
        isOnline: true,
        isOnRide: false,
        status: 'approved',
        currentLocation: {
            $near: {
                $geometry: { type: 'Point', coordinates: [lng, lat] },
                $maxDistance: dist,
            },
        },
    };
    if (vehicleType) filter.vehicleType = vehicleType;

    const drivers = await Driver.find(filter)
        .limit(20)
        .select('currentLocation vehicleType vehiclePlate vehicleColor vehicleModel rating totalRides')
        .populate('userId', 'name avatarUrl');

    return res.status(200).json(new apiResponse(200, drivers, 'Nearby drivers fetched'));
});

export { createTrip, getTripById, cancelTrip, cancelTripByDriver, updateTripStatusByDriver, markTripArrived, getNearbyDrivers };
