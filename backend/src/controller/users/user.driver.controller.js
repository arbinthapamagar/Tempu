import { User } from '../../models/user.model.js';
import { Driver } from '../../models/driver.model.js';
import { Subscription } from '../../models/subscription.model.js';
import { Document } from '../../models/doeument.model.js';
import { DOCUMENT_TYPES } from '../../constants/documentTypes.js';
import { Trip } from '../../models/trip.model.js';
import { Withdrawal } from '../../models/withdrawal.model.js';
import { Transaction } from '../../models/transaction.model.js';
import { apiError } from '../../utils/apiError.js';
import { apiResponse } from '../../utils/apiResponse.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { uploadOnCloudinary } from '../../utils/cloudinary.js';
import { sendEmail } from '../../config/sendEmail.js';
import { currentDispatchRadius, maxDispatchRadius, compatibleTypes, metresBetween } from '../../config/dispatch.js';
import { welcomeDriverTemplate } from '../../utils/welcomeEmailTemplate.js';
import { driverCancelStanding, currentDemand } from '../../utils/standingService.js';
import { surgeAt } from '../../utils/demand.js';
import { POOL_KM } from '../../config/dispatch.js';
import { levelFor } from '../../utils/levels.js';
import mongoose from 'mongoose';
import { blockMessage } from '../../utils/cancelPolicy.js';
import { minTopup, topupBlockReason } from '../../utils/rideFee.js';
import { loadDriverFee, feeInfo } from '../../utils/driverFeeConfig.js';
import { sectionsFor, summary, resubmit, sectionForDoc, sectionsForFields } from '../../utils/driverVerification.js';


const registerAsDriver = asyncHandler(async (req, res) => {
    const { vehicleType, vehiclePlate, vehicleModel, vehicleColor, vehicleYear, licenseNumber, licenseExpiry } = req.body;
    if (!vehicleType || !vehiclePlate || !licenseNumber || !licenseExpiry) {
        throw new apiError(400, 'vehicleType, vehiclePlate, licenseNumber, and licenseExpiry are required');
    }

    const fields = {
        vehicleType,
        vehiclePlate: vehiclePlate.trim().toUpperCase(),
        vehicleModel: vehicleModel || null,
        vehicleColor: vehicleColor || null,
        vehicleYear: vehicleYear ? parseInt(vehicleYear) : null,
        licenseNumber: licenseNumber.trim(),
        licenseExpiry: new Date(licenseExpiry),
    };

    // The same person re-submitting step 1 (they went back, or a document
    // upload failed and they retried) must not be locked out by their own
    // earlier application: update it while it is still under review.
    const existing = await Driver.findOne({ userId: req.user._id });
    if (existing && !['pending', 'rejected'].includes(existing.status)) {
        throw new apiError(400, 'You are already registered as a driver');
    }

    // Plate / licence belonging to SOMEONE ELSE is a real conflict.
    const notMine = existing ? { _id: { $ne: existing._id } } : {};
    if (await Driver.findOne({ vehiclePlate: fields.vehiclePlate, ...notMine })) {
        throw new apiError(409, 'This vehicle plate is already registered to another driver');
    }
    if (await Driver.findOne({ licenseNumber: fields.licenseNumber, ...notMine })) {
        throw new apiError(409, 'This license number is already registered to another driver');
    }

    if (existing) {
        const changed = Object.keys(fields).filter((k) => String(existing[k] ?? '') !== String(fields[k] ?? ''));
        Object.assign(existing, fields, { status: 'pending' });
        resubmit(existing, sectionsForFields(changed));
        await existing.save();
        return res.status(200).json(new apiResponse(200, existing, 'Driver application updated. Pending admin approval.'));
    }

    const driver = new Driver({ userId: req.user._id, ...fields });
    resubmit(driver, ['vehicle', 'licence']);
    await driver.save();

    await User.findByIdAndUpdate(req.user._id, { driverProfile: driver._id, role: 'driver' });

    // Driver application received - send a driver welcome email (best effort).
    if (req.user.email) {
        await sendEmail({
            sendTo: req.user.email,
            subject: 'Your Tempu driver application 🛺',
            html: welcomeDriverTemplate({ name: req.user.name }),
        });
    }

    return res.status(201).json(new apiResponse(201, driver, 'Driver registered. Pending admin approval.'));
});

const getMyDriverProfile = asyncHandler(async (req, res) => {
    const driver = await Driver.findOne({ userId: req.user._id });
    if (!driver) throw new apiError(404, 'Driver profile not found');

    const documents = await Document.find({ driverId: driver._id }).sort({ type: 1 });
    // Is this driver also serving a subscription (primary or backup on an
    // active/paused parent plan)? Used to show the subscription illustration too.
    const subscriptionDriver = !!(await Subscription.exists({
        status: { $in: ['active', 'paused'] },
        $or: [{ primaryDriver: driver._id }, { backupDrivers: driver._id }],
    }));
    const fee = feeInfo(await loadDriverFee(), driver.topupBalance);
    return res.status(200).json(new apiResponse(200, { driver, documents, subscriptionDriver, fee }, 'Driver profile fetched'));
});

const updateDriverProfile = asyncHandler(async (req, res) => {
    const driver = await Driver.findOne({ userId: req.user._id });
    if (!driver) throw new apiError(404, 'Driver profile not found');

    const { vehicleModel, vehicleColor, vehicleYear, vehicleCapacity } = req.body;
    const updates = {};
    if (vehicleModel) updates.vehicleModel = vehicleModel;
    if (vehicleColor) updates.vehicleColor = vehicleColor;
    if (vehicleYear) updates.vehicleYear = parseInt(vehicleYear);
    if (vehicleCapacity) updates.vehicleCapacity = parseInt(vehicleCapacity);

    const updated = await Driver.findByIdAndUpdate(driver._id, updates, { new: true });
    return res.status(200).json(new apiResponse(200, updated, 'Driver profile updated'));
});

const uploadDriverDocument = asyncHandler(async (req, res) => {
    const driver = await Driver.findOne({ userId: req.user._id });
    if (!driver) throw new apiError(404, 'Driver profile not found. Register as driver first.');

    const { type } = req.body;
    const localFilePath = req.file?.path;
    if (!type) throw new apiError(400, 'Document type is required');
    if (!localFilePath) throw new apiError(400, 'Document file is required');

    if (!DOCUMENT_TYPES.includes(type)) throw new apiError(400, `Document type must be one of: ${DOCUMENT_TYPES.join(', ')}`);

    const result = await uploadOnCloudinary(localFilePath);
    if (!result?.secure_url) throw new apiError(500, 'Failed to upload document');

    const document = await Document.findOneAndUpdate(
        { driverId: driver._id, type },
        {
            fileUrl: result.secure_url,
            mimeType: req.file.mimetype || null,
            fileName: req.file.originalname || null,
            status: 'pending',
            rejectionReason: null,
            verifiedBy: null,
            verifiedAt: null,
        },
        { upsert: true, new: true }
    );
    // A new file sends its section back for review.
    resubmit(driver, [sectionForDoc(type)]);
    await driver.save();

    return res.status(201).json(new apiResponse(201, document, 'Document uploaded. Pending review.'));
});

// Sign-up checklist: every section with its status and the admin's reason.
const getMyVerification = asyncHandler(async (req, res) => {
    const driver = await Driver.findOne({ userId: req.user._id });
    if (!driver) throw new apiError(404, 'Driver profile not found');
    const documents = await Document.find({ driverId: driver._id }).lean();
    const sections = sectionsFor(driver, documents);
    return res.status(200).json(new apiResponse(200, { status: driver.status, sections, summary: summary(sections) }, 'Verification'));
});

// Fix the vehicle or licence details (e.g. after the admin rejected them).
const DETAIL_FIELDS = {
    vehicle: ['vehicleType', 'vehicleModel', 'vehiclePlate', 'vehicleColor', 'vehicleYear'],
    licence: ['licenseNumber', 'licenseExpiry'],
};
const updateVerificationDetails = asyncHandler(async (req, res) => {
    const key = req.params.section;
    const allowed = DETAIL_FIELDS[key];
    if (!allowed) throw new apiError(400, 'Only vehicle or licence details can be changed here');
    const driver = await Driver.findOne({ userId: req.user._id });
    if (!driver) throw new apiError(404, 'Driver profile not found');
    if (driver.status === 'approved' && driver.verification?.[key]?.status !== 'rejected') {
        throw new apiError(400, 'Your account is approved. Contact support to change these details.');
    }
    const body = req.body || {};
    const next = {};
    for (const f of allowed) {
        if (body[f] === undefined) continue;
        let v = body[f] === '' ? null : body[f];
        if (f === 'vehiclePlate' && v) v = String(v).trim().toUpperCase();
        if (['vehicleModel', 'vehicleColor', 'licenseNumber'].includes(f) && v) v = String(v).trim();
        if (f === 'vehicleYear' && v != null) {
            v = parseInt(v, 10);
            if (!Number.isFinite(v) || v < 1980 || v > new Date().getFullYear() + 1) throw new apiError(400, 'Enter a real vehicle year');
        }
        if (f === 'licenseExpiry' && v) {
            v = new Date(v);
            if (Number.isNaN(v.getTime())) throw new apiError(400, 'Enter the licence expiry as YYYY-MM-DD');
        }
        if (f === 'vehicleType' && !['bike', 'scooter', 'tuktuk', 'tuktuk_delivery', 'comfort'].includes(v)) throw new apiError(400, 'Choose a vehicle type');
        next[f] = v;
    }
    for (const f of ['vehicleType', 'vehiclePlate', 'licenseNumber', 'licenseExpiry']) {
        if (f in next && !next[f]) throw new apiError(400, `${f} is required`);
    }
    const other = { _id: { $ne: driver._id } };
    if (next.vehiclePlate && await Driver.exists({ vehiclePlate: next.vehiclePlate, ...other })) {
        throw new apiError(409, 'This vehicle plate is already registered to another driver');
    }
    if (next.licenseNumber && await Driver.exists({ licenseNumber: next.licenseNumber, ...other })) {
        throw new apiError(409, 'This license number is already registered to another driver');
    }
    Object.assign(driver, next);
    resubmit(driver, [key]);
    await driver.save();
    const documents = await Document.find({ driverId: driver._id }).lean();
    const sections = sectionsFor(driver, documents);
    return res.status(200).json(new apiResponse(200, { status: driver.status, sections, summary: summary(sections) }, 'Sent for review'));
});

const goOnline = asyncHandler(async (req, res) => {
    const driver = await Driver.findOne({ userId: req.user._id });
    if (!driver) throw new apiError(404, 'Driver profile not found');
    if (driver.status !== 'approved') throw new apiError(403, `Driver account is ${driver.status}`);
    const standing = await driverCancelStanding(driver._id);
    if (standing.blocked) throw new apiError(403, blockMessage(standing, 'driver'));
    // Drivers must keep a top-up to ride; Tempu's fee comes out of it.
    const feeCfg = await loadDriverFee();
    const short = topupBlockReason(driver.topupBalance, minTopup(feeCfg), feeCfg, 'online');
    if (short) throw new apiError(402, short);

    driver.isOnline = true;
    driver.lastActiveAt = new Date();
    await driver.save();
    return res.status(200).json(new apiResponse(200, { isOnline: true }, 'You are now online'));
});

const goOffline = asyncHandler(async (req, res) => {
    const driver = await Driver.findOne({ userId: req.user._id });
    if (!driver) throw new apiError(404, 'Driver profile not found');
    if (driver.isOnRide) throw new apiError(400, 'Cannot go offline while on a ride');

    driver.isOnline = false;
    driver.lastActiveAt = new Date();
    await driver.save();
    return res.status(200).json(new apiResponse(200, { isOnline: false }, 'You are now offline'));
});

const updateDriverLocation = asyncHandler(async (req, res) => {
    const { longitude, latitude } = req.body;
    if (longitude === undefined || latitude === undefined) {
        throw new apiError(400, 'Longitude and latitude are required');
    }

    const lng = parseFloat(longitude);
    const lat = parseFloat(latitude);
    if (isNaN(lng) || isNaN(lat)) throw new apiError(400, 'Invalid coordinates');
    if (lng < -180 || lng > 180 || lat < -90 || lat > 90) throw new apiError(400, 'Coordinates out of range');

    const driver = await Driver.findOne({ userId: req.user._id });
    if (!driver) throw new apiError(404, 'Driver profile not found');

    driver.currentLocation = { type: 'Point', coordinates: [lng, lat] };
    driver.lastActiveAt = new Date();
    await driver.save();
    return res.status(200).json(new apiResponse(200, {}, 'Location updated'));
});

const getNearbyTrips = asyncHandler(async (req, res) => {
    const { longitude, latitude } = req.query;
    if (!longitude || !latitude) throw new apiError(400, 'Longitude and latitude are required');

    const driver = await Driver.findOne({ userId: req.user._id });
    if (!driver) throw new apiError(404, 'Driver profile not found');
    if (driver.status !== 'approved') throw new apiError(403, 'Driver account not approved');
    if (!driver.isOnline) throw new apiError(400, 'You must be online to see nearby trips');
    const blockStanding = await driverCancelStanding(driver._id);
    if (blockStanding.blocked) throw new apiError(403, blockMessage(blockStanding, 'driver'));
    // A driver already on a ride is not offered new requests.
    if (driver.isOnRide) {
        return res.status(200).json(new apiResponse(200, [], 'You are on a ride'));
    }

    const serves = compatibleTypes(driver.vehicleType);

    // Upper bound for the candidate search = the widest final ring across the
    // request types this driver can serve. Per-trip, time-tiered filtering
    // below narrows it to whichever ring each trip has reached for its age.
    const searchRadius = Math.max(...serves.map(maxDispatchRadius));
    const driverCoords = [parseFloat(longitude), parseFloat(latitude)];

    // $geoNear must name the index because the trips collection has two 2dsphere
    // indexes (pickup.location + dropoff.location); distanceField gives us the
    // metres to each pickup so we can apply the per-trip ring below.
    const candidates = await Trip.aggregate([
        {
            $geoNear: {
                near: { type: 'Point', coordinates: driverCoords },
                key: 'pickup.location',
                distanceField: 'distanceMeters',
                maxDistance: searchRadius,
                spherical: true,
                query: { status: 'pending', vehicleType: { $in: serves } },
            },
        },
        { $limit: 40 },
    ]);

    // A trip is only offered to this driver if they're inside the ring the trip
    // has widened to for its current age (100 m → 500 m → 1 km for scooter,
    // etc.). currentDispatchRadius returns null once past the last tier, so an
    // expired ("no driver found") trip is dropped here too.
    const now = Date.now();
    const visible = candidates
        .filter((t) => {
            const radius = currentDispatchRadius(t.vehicleType, t.createdAt, now);
            return radius !== null && t.distanceMeters <= radius;
        })
        .slice(0, 20);

    const trips = await withRequestInfo(visible);
    return res.status(200).json(new apiResponse(200, trips, 'Nearby trips fetched'));
});

// Rider info, km and rider level for request cards (nearby list and pool).
async function withRequestInfo(list) {
    // Aggregation returns plain docs — populate the rider fields the app needs.
    const trips = await Trip.populate(list, { path: 'userId', select: 'name rating avatarUrl' });

    // Distances for the request card: driver to pickup, and pickup to drop-off
    // (A to B). Older trips may have no stored distance, so work it out.
    trips.forEach((t) => {
        t.pickupKm = Math.round(t.distanceMeters || 0) / 1000;
        const ab = Number(t.distance) > 0
            ? Number(t.distance)
            : metresBetween(t.pickup.location.coordinates, t.dropoff.location.coordinates) / 1000;
        t.tripKm = Math.round(ab * 1000) / 1000;
    });

    // Each customer's level (Basic/Gold/Platinum/Diamond), shown on the request.
    const riderIds = [...new Set(trips.map((t) => String(t.userId?._id || t.userId)).filter(Boolean))];
    if (riderIds.length) {
        const counts = await Trip.aggregate([
            { $match: { userId: { $in: riderIds.map((id) => new mongoose.Types.ObjectId(id)) }, status: 'completed' } },
            { $group: { _id: '$userId', n: { $sum: 1 } } },
        ]);
        const byId = Object.fromEntries(counts.map((c) => [String(c._id), c.n]));
        trips.forEach((t) => { t.riderLevel = levelFor(byId[String(t.userId?._id || t.userId)] || 0).id; });
    }
    return trips;
}

// Demand tab: every open request within POOL_KM, not only the ones the
// widening ring has sent to this driver. forYou = already sent to them.
// Busy areas and the nearest come first. Drivers can bid on any of them.
const getTripPool = asyncHandler(async (req, res) => {
    const { longitude, latitude } = req.query;
    if (!longitude || !latitude) throw new apiError(400, 'Longitude and latitude are required');
    const driver = await Driver.findOne({ userId: req.user._id });
    if (!driver) throw new apiError(404, 'Driver profile not found');
    if (driver.status !== 'approved') throw new apiError(403, 'Driver account not approved');
    if (driver.isOnRide) return res.status(200).json(new apiResponse(200, [], 'You are on a ride'));

    const driverCoords = [parseFloat(longitude), parseFloat(latitude)];
    const candidates = await Trip.aggregate([
        {
            $geoNear: {
                near: { type: 'Point', coordinates: driverCoords },
                key: 'pickup.location',
                distanceField: 'distanceMeters',
                maxDistance: POOL_KM * 1000,
                spherical: true,
                query: { status: 'pending', vehicleType: { $in: compatibleTypes(driver.vehicleType) } },
            },
        },
        { $limit: 60 },
    ]);
    const now = Date.now();
    const zones = await currentDemand();
    const open = candidates
        .filter((t) => currentDispatchRadius(t.vehicleType, t.createdAt, now) !== null)
        .map((t) => {
            const ring = currentDispatchRadius(t.vehicleType, t.createdAt, now);
            const [lng, lat] = t.pickup.location.coordinates;
            const zone = zones.find((z) => surgeAt([z], { lat, lng }) > 1);
            return { ...t, forYou: t.distanceMeters <= ring, demand: zone ? { multiplier: zone.multiplier, tier: zone.tier } : null };
        })
        .sort((a, b) => (b.forYou - a.forYou) || ((b.demand?.multiplier || 1) - (a.demand?.multiplier || 1)) || (a.distanceMeters - b.distanceMeters))
        .slice(0, 30);
    const trips = await withRequestInfo(open);
    return res.status(200).json(new apiResponse(200, trips, 'Ride pool'));
});

const getMyEarnings = asyncHandler(async (req, res) => {
    const driver = await Driver.findOne({ userId: req.user._id }).select('earnings walletBalance topupBalance totalRides rating totalRatings cancelledRides').lean();
    if (!driver) throw new apiError(404, 'Driver profile not found');
    // feePercent, minBalance and canGoOnline sit next to topupBalance.
    const out = { ...driver, ...feeInfo(await loadDriverFee(), driver.topupBalance) };
    return res.status(200).json(new apiResponse(200, out, 'Earnings fetched'));
});

// Earnings breakdown for the driver app: today / this-week / this-month totals
// plus a per-day series for a chart. Supports ?from=YYYY-MM-DD&to=YYYY-MM-DD to
// filter the chart range (defaults to the last 7 days). All day bucketing is in
// Nepal time (UTC+5:45).
const NEPAL_TZ = 'Asia/Kathmandu';
const NEPAL_OFFSET_MS = (5 * 60 + 45) * 60 * 1000;

// UTC instant of Nepal-local midnight for the day containing `d`.
function nepalStartOfDay(d) {
    const wall = new Date(d.getTime() + NEPAL_OFFSET_MS);
    wall.setUTCHours(0, 0, 0, 0);
    return new Date(wall.getTime() - NEPAL_OFFSET_MS);
}

const getEarningsBreakdown = asyncHandler(async (req, res) => {
    const driver = await Driver.findOne({ userId: req.user._id }).select('_id');
    if (!driver) throw new apiError(404, 'Driver profile not found');

    const now = new Date();
    const startToday = nepalStartOfDay(now);
    // Start of the current week (Monday) in Nepal time.
    const wallNow = new Date(now.getTime() + NEPAL_OFFSET_MS);
    const daysSinceMon = (wallNow.getUTCDay() + 6) % 7;
    const startWeek = new Date(startToday.getTime() - daysSinceMon * 86400000);
    // Start of the current month in Nepal time.
    const wallMonth = new Date(now.getTime() + NEPAL_OFFSET_MS);
    wallMonth.setUTCDate(1); wallMonth.setUTCHours(0, 0, 0, 0);
    const startMonth = new Date(wallMonth.getTime() - NEPAL_OFFSET_MS);

    const base = { driverId: driver._id, type: 'trip_earning', status: 'completed' };

    // Totals (single pass since the earliest of the three boundaries).
    const earliest = new Date(Math.min(startToday.getTime(), startWeek.getTime(), startMonth.getTime()));
    const [totalsAgg] = await Transaction.aggregate([
        { $match: { ...base, createdAt: { $gte: earliest } } },
        {
            $group: {
                _id: null,
                today: { $sum: { $cond: [{ $gte: ['$createdAt', startToday] }, '$amount', 0] } },
                week: { $sum: { $cond: [{ $gte: ['$createdAt', startWeek] }, '$amount', 0] } },
                month: { $sum: { $cond: [{ $gte: ['$createdAt', startMonth] }, '$amount', 0] } },
            },
        },
    ]);
    const totals = {
        today: totalsAgg?.today || 0,
        week: totalsAgg?.week || 0,
        month: totalsAgg?.month || 0,
    };

    // Chart range: ?from/?to, else the last 7 days.
    const from = req.query.from ? nepalStartOfDay(new Date(req.query.from)) : nepalStartOfDay(new Date(now.getTime() - 6 * 86400000));
    const toDayStart = req.query.to ? nepalStartOfDay(new Date(req.query.to)) : startToday;
    const to = new Date(toDayStart.getTime() + 86400000 - 1); // end of the 'to' day

    const rows = await Transaction.aggregate([
        { $match: { ...base, createdAt: { $gte: from, $lte: to } } },
        {
            $group: {
                _id: { $dateToString: { date: '$createdAt', format: '%Y-%m-%d', timezone: NEPAL_TZ } },
                amount: { $sum: '$amount' },
                rides: { $sum: 1 },
            },
        },
    ]);
    const byDay = new Map(rows.map((r) => [r._id, r]));

    // Fill every day in the range so the chart has one bar per day (capped at 92).
    const series = [];
    const maxDays = 92;
    for (let t = from.getTime(), i = 0; t <= to.getTime() && i < maxDays; t += 86400000, i++) {
        const key = new Date(t + NEPAL_OFFSET_MS).toISOString().slice(0, 10);
        const hit = byDay.get(key);
        series.push({ date: key, amount: hit?.amount || 0, rides: hit?.rides || 0 });
    }

    // Per-trip fee, take-home and km for completed trips in the range.
    // Older trips may lack driverNet / km, so fall back where we can.
    const tripMatch = { driverId: driver._id, status: 'completed', completedAt: { $gte: from, $lte: to } };
    const tripFields = {
        fare: { $ifNull: ['$finalPrice', '$offeredPrice'] },
        fee: { $ifNull: ['$platformFee', 0] },
        net: { $ifNull: ['$driverNet', { $subtract: [{ $ifNull: ['$finalPrice', '$offeredPrice'] }, { $ifNull: ['$platformFee', 0] }] }] },
        // Km driven = to pickup + pickup to drop-off; unknown without the trip distance.
        km: {
            $cond: [
                { $gt: [{ $ifNull: ['$distance', 0] }, 0] },
                { $add: ['$distance', { $ifNull: ['$driverToPickupKm', 0] }] },
                null,
            ],
        },
    };
    const [tripAgg] = await Trip.aggregate([
        { $match: tripMatch },
        { $project: tripFields },
        {
            $group: {
                _id: null,
                trips: { $sum: 1 },
                fares: { $sum: '$fare' },
                fees: { $sum: '$fee' },
                net: { $sum: '$net' },
                kmTrips: { $sum: { $cond: [{ $gt: ['$km', 0] }, 1, 0] } },
                km: { $sum: { $cond: [{ $gt: ['$km', 0] }, '$km', 0] } },
                netWithKm: { $sum: { $cond: [{ $gt: ['$km', 0] }, '$net', 0] } },
            },
        },
    ]);
    const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
    const summary = {
        trips: tripAgg?.trips || 0,
        fares: r2(tripAgg?.fares),
        feesPaid: r2(tripAgg?.fees),
        net: r2(tripAgg?.net),
        km: r2(tripAgg?.km),
        kmTrips: tripAgg?.kmTrips || 0,
        // Average take-home per km over trips with known km.
        avgPerKm: tripAgg?.km > 0 ? r2(tripAgg.netWithKm / tripAgg.km) : null,
    };

    // Each day: trips, fees, what they kept, km and Rs/km (Nepal days).
    const dayAgg = await Trip.aggregate([
        { $match: tripMatch },
        { $project: { ...tripFields, day: { $dateToString: { date: '$completedAt', format: '%Y-%m-%d', timezone: NEPAL_TZ } } } },
        {
            $group: {
                _id: '$day',
                trips: { $sum: 1 },
                fares: { $sum: '$fare' },
                fees: { $sum: '$fee' },
                net: { $sum: '$net' },
                km: { $sum: { $cond: [{ $gt: ['$km', 0] }, '$km', 0] } },
                netWithKm: { $sum: { $cond: [{ $gt: ['$km', 0] }, '$net', 0] } },
            },
        },
        { $sort: { _id: -1 } },
    ]);
    const days = dayAgg.map((d) => ({
        date: d._id,
        trips: d.trips,
        fares: r2(d.fares),
        fees: r2(d.fees),
        net: r2(d.net),
        km: r2(d.km),
        perKm: d.km > 0 ? r2(d.netWithKm / d.km) : null,
    }));

    const recent = await Trip.aggregate([
        { $match: tripMatch },
        { $sort: { completedAt: -1 } },
        { $limit: 30 },
        {
            $project: {
                ...tripFields,
                completedAt: 1,
                paymentMethod: 1,
                distance: 1,
                driverToPickupKm: 1,
                pickup: '$pickup.address',
                dropoff: '$dropoff.address',
            },
        },
    ]);
    const trips = recent.map((t) => ({
        ...t,
        fare: r2(t.fare),
        fee: r2(t.fee),
        net: r2(t.net),
        km: t.km > 0 ? r2(t.km) : null,
        perKm: t.km > 0 ? r2(t.net / t.km) : null,
    }));

    return res.status(200).json(
        new apiResponse(200, {
            totals,
            series,
            summary,
            days,
            trips,
            range: { from: from.toISOString(), to: to.toISOString() },
        }, 'Earnings breakdown')
    );
});

// Top up the prepaid balance Tempu's fee is taken from.
// Standby payment: no real gateway yet — the amount is recorded and credited
// immediately. Swap for a verified gateway callback when integrating eSewa/
// Khalti/bank for real.
const MIN_WITHDRAWAL = 100;

const requestWithdrawal = asyncHandler(async (req, res) => {
    const { amount, method, destination = {}, note } = req.body;
    // Earnings and bonuses come from the wallet; unused top-up can be taken back too.
    const source = req.body.source === 'topup' ? 'topup' : 'wallet';
    const field = source === 'topup' ? 'topupBalance' : 'walletBalance';

    const parsedAmount = parseFloat(amount);
    if (!parsedAmount || parsedAmount <= 0) throw new apiError(400, 'Valid amount is required');
    if (parsedAmount < MIN_WITHDRAWAL) throw new apiError(400, `Minimum withdrawal is NPR ${MIN_WITHDRAWAL}`);

    if (!['bank', 'khalti', 'esewa'].includes(method)) {
        throw new apiError(400, 'Method must be bank, khalti or esewa');
    }

    // Validate destination details per method
    if (method === 'bank') {
        if (!destination.bankName || !destination.accountName || !destination.accountNumber) {
            throw new apiError(400, 'Bank name, account name and account number are required');
        }
    } else if (!destination.walletId) {
        throw new apiError(400, `Your ${method} ID / phone number is required`);
    }

    const driver = await Driver.findOne({ userId: req.user._id });
    if (!driver) throw new apiError(404, 'Driver profile not found');

    // Atomically hold the funds so a driver can't request more than they have.
    const held = await Driver.findOneAndUpdate(
        { _id: driver._id, [field]: { $gte: parsedAmount } },
        { $inc: { [field]: -parsedAmount } },
        { new: true }
    );
    if (!held) throw new apiError(400, source === 'topup' ? 'Not enough top-up balance' : 'Insufficient wallet balance');

    const withdrawal = await Withdrawal.create({
        driverId: driver._id,
        amount: parsedAmount,
        source,
        method,
        destination: {
            bankName: destination.bankName || null,
            accountName: destination.accountName || null,
            accountNumber: destination.accountNumber || null,
            walletId: destination.walletId || null,
        },
        note: note?.trim() || null,
        status: 'pending',
    });

    return res.status(201).json(
        new apiResponse(201, { withdrawal, walletBalance: held.walletBalance, topupBalance: held.topupBalance },
            source === 'topup' && held.topupBalance < 50 ? 'Withdrawal requested. Your top-up is now low: top up again before you go online.' : 'Withdrawal requested')
    );
});

const getMyWithdrawals = asyncHandler(async (req, res) => {
    const driver = await Driver.findOne({ userId: req.user._id }).select('_id');
    if (!driver) throw new apiError(404, 'Driver profile not found');

    const withdrawals = await Withdrawal.find({ driverId: driver._id })
        .sort({ createdAt: -1 })
        .limit(50);

    return res.status(200).json(new apiResponse(200, withdrawals, 'Withdrawals fetched'));
});

export {
    registerAsDriver, getMyDriverProfile, updateDriverProfile, uploadDriverDocument,
    goOnline, goOffline, updateDriverLocation, getNearbyTrips, getTripPool, getMyVerification, updateVerificationDetails, getMyEarnings,
    requestWithdrawal, getMyWithdrawals, getEarningsBreakdown,
};
