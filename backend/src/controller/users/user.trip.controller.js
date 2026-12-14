import { Trip } from '../../models/trip.model.js';
import { Pricing } from '../../models/pricing.model.js';
import { computeStandardFare, fareMultipliers, nepalHour, MAX_TRIP_KM, fairPerKmOf } from '../../utils/fareCalc.js';
import { roadKm } from '../../utils/roadDistance.js';
import { Driver } from '../../models/driver.model.js';
import { levelFor } from '../../utils/levels.js';
import { customerCancelStanding, customerLevel, driverCancelStanding, currentDemand, demandAtPickup } from '../../utils/standingService.js';
import { apiError } from '../../utils/apiError.js';
import { apiResponse } from '../../utils/apiResponse.js';
import { asyncHandler } from '../../utils/asyncHandler.js';

function metresBetween([lng1, lat1], [lng2, lat2]) {
    const R = 6371000, toRad = (d) => (d * Math.PI) / 180;
    const dLat = toRad(lat2 - lat1), dLng = toRad(lng2 - lng1);
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(a));
}

// Standard fare for a vehicle/route, so the app can show it and floor the bid.
const getFareQuote = asyncHandler(async (req, res) => {
    const { vehicleType, distanceKm, city, lat1, lng1, lat2, lng2 } = req.query;
    if (!vehicleType) throw new apiError(400, 'vehicleType is required');

    // Always the road distance A -> B when both points are known.
    let km = parseFloat(distanceKm);
    let straightKm = null;
    let distanceSource = 'given';
    let straightMetres = null;
    if (lat1 && lng1 && lat2 && lng2) {
        const a = [parseFloat(lng1), parseFloat(lat1)];
        const b = [parseFloat(lng2), parseFloat(lat2)];
        straightMetres = Math.round(metresBetween(a, b));
        const r = await roadKm(a, b);
        km = r.km; straightKm = r.straightKm; distanceSource = r.source;
    }
    if (!km || km <= 0) throw new apiError(400, 'distanceKm or pickup/dropoff coordinates are required');
    if (km > MAX_TRIP_KM) {
        throw new apiError(400, `Pickup and drop-off are ${Math.round(km)} km apart. Tempu rides are within the city, so check your pickup location.`);
    }

    const pricing = await Pricing.findOne({ key: 'global' });
    const zone = lat1 && lng1 ? await demandAtPickup({ lat: parseFloat(lat1), lng: parseFloat(lng1) }) : { multiplier: 1, tier: 'normal' };
    const surge = zone.multiplier;
    // Nepal time, same moment for the fare and its breakdown.
    const now = new Date();
    const hour = nepalHour(now);
    const opts = { vehicleType, distanceKm: km, cityName: city || null, surge, hour, now };
    const standardFare = pricing ? computeStandardFare(pricing, opts) : null;
    const multipliers = pricing ? { ...fareMultipliers(pricing, opts), demandTier: zone.tier } : null;

    return res.status(200).json(new apiResponse(200, {
        vehicleType, distanceKm: km, straightKm, straightMetres, distanceSource, standardFare, surge, multipliers,
        fairPerKm: pricing ? fairPerKmOf(pricing, vehicleType) : null,
    }, 'Fare quote'));
});

// GET /users/standing - level + cancellation status, as a customer and (if
// they drive) as a driver.
const getMyStanding = asyncHandler(async (req, res) => {
    const [level, cancel, driver] = await Promise.all([
        customerLevel(req.user._id),
        customerCancelStanding(req.user._id),
        Driver.findOne({ userId: req.user._id }).select('totalRides status').lean(),
    ]);
    let asDriver = null;
    if (driver) {
        asDriver = {
            level: levelFor(driver.totalRides),
            cancel: await driverCancelStanding(driver._id),
        };
    }
    return res.status(200).json(new apiResponse(200, { customer: { level, cancel }, driver: asDriver }, 'Standing'));
});

// GET /users/demand - demand zones (busy areas with higher fares).
const getDemandZones = asyncHandler(async (req, res) => {
    const zones = await currentDemand();
    return res.status(200).json(new apiResponse(200, { zones, updatedAt: new Date() }, 'Demand zones'));
});

const getTripHistory = asyncHandler(async (req, res) => {
    const { status } = req.query;
    // Clamp: "?limit=abc" used to 500 (NaN skip) and a huge limit dumped everything.
    const page = Math.max(1, parseInt(req.query.page) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit) || 20));
    const skip = (page - 1) * limit;

    const filter = { userId: req.user._id };
    // status may be a single value or a comma list (e.g. "cancelled,expired").
    if (status) {
        const list = String(status).split(',').map((s) => s.trim()).filter(Boolean);
        filter.status = list.length > 1 ? { $in: list } : list[0];
    }

    const [trips, total, byStatus] = await Promise.all([
        Trip.find(filter)
            .sort({ createdAt: -1 })
            .skip(skip)
            .limit(limit)
            .populate({
                path: 'driverId',
                select: 'vehicleType vehiclePlate vehicleModel vehicleColor rating userId',
                populate: { path: 'userId', select: 'name avatarUrl' },
            }),
        Trip.countDocuments(filter),
        // Totals per status across ALL of the rider's trips, so filter chips
        // show real counts rather than counts of the loaded page.
        Trip.aggregate([
            { $match: { userId: req.user._id } },
            { $group: { _id: '$status', n: { $sum: 1 } } },
        ]),
    ]);
    const counts = Object.fromEntries(byStatus.map((r) => [r._id, r.n]));

    return res.status(200).json(
        new apiResponse(200, {
            trips,
            counts,
            pagination: { total, page, limit, pages: Math.ceil(total / limit) },
        }, 'Trip history fetched')
    );
});

const getTripById = asyncHandler(async (req, res) => {
    const trip = await Trip.findOne({ _id: req.params.id, userId: req.user._id })
        .populate({
            path: 'driverId',
            select: 'vehicleType vehiclePlate vehicleModel vehicleColor rating currentLocation userId',
            populate: { path: 'userId', select: 'name phone avatarUrl' },
        });
    if (!trip) throw new apiError(404, 'Trip not found');
    return res.status(200).json(new apiResponse(200, trip, 'Trip fetched'));
});

// The rider's trip that is still in play (posted, accepted, driver on the way
// or in progress), so the app can resume it after being closed. Null if none.
const ACTIVE_STATUSES = ['pending', 'accepted', 'arriving', 'started'];
const getActiveTrip = asyncHandler(async (req, res) => {
    const trip = await Trip.findOne({ userId: req.user._id, status: { $in: ACTIVE_STATUSES } })
        .sort({ createdAt: -1 })
        .populate({
            path: 'driverId',
            select: 'vehicleType vehiclePlate vehicleModel vehicleColor rating currentLocation userId',
            populate: { path: 'userId', select: 'name phone avatarUrl' },
        });
    return res.status(200).json(new apiResponse(200, trip || null, trip ? 'Active trip' : 'No active trip'));
});

export { getTripHistory, getTripById, getFareQuote, getActiveTrip, getMyStanding, getDemandZones };
