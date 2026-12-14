// Passenger side of monthly plans (Tempu only): a regular route such as home
// to school, work or hospital at fixed times. An admin assigns the driver.
import { Subscription } from '../../models/subscription.model.js';
import { User } from '../../models/user.model.js';
import { Pricing } from '../../models/pricing.model.js';
import { apiError } from '../../utils/apiError.js';
import { apiResponse } from '../../utils/apiResponse.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { metresBetween } from '../../config/dispatch.js';
import { computeStandardFare, MAX_TRIP_KM } from '../../utils/fareCalc.js';
import {
    PLAN_VEHICLE, minutesOf, nepalDate, runsOn, monthlyQuote, cleanDays, addHistory,
} from '../../utils/subscriptionMatch.js';
import { notifyAdmins } from '../../utils/subscriptionCover.js';

const PURPOSES = ['school', 'work', 'hospital', 'other'];
const DRIVER_FIELDS = {
    select: 'vehicleType vehiclePlate vehicleModel vehicleColor rating totalRides userId',
    populate: { path: 'userId', select: 'name phone avatarUrl' },
};

function pointOf(p, what) {
    const c = p?.location?.coordinates;
    if (!p?.address || !Array.isArray(c) || c.length !== 2 || !c.every((n) => Number.isFinite(Number(n)))) {
        throw new apiError(400, `${what} address and map location are required`);
    }
    return { address: String(p.address).slice(0, 200), location: { type: 'Point', coordinates: c.map(Number) } };
}

async function quoteFor(pickup, dropoff, days, roundTrip) {
    const km = metresBetween(pickup.location.coordinates, dropoff.location.coordinates) / 1000;
    if (km < 0.3) throw new apiError(400, 'The two places must be more than 300 m apart');
    if (km > MAX_TRIP_KM) throw new apiError(400, `The two places are ${Math.round(km)} km apart. Monthly plans are within the city.`);
    const pricing = await Pricing.findOne({ key: 'global' });
    // Daytime rate with no surge and no rain boost: a month's price shouldn't
    // swing with rush hour or with the weather on the day someone signs up.
    const calm = pricing ? { ...pricing.toObject(), premium: { ...(pricing.premium?.toObject?.() || pricing.premium || {}), multiplier: 1 } } : null;
    const perRide = calm ? computeStandardFare(calm, { vehicleType: PLAN_VEHICLE, distanceKm: km, hour: 12 }) : null;
    const base = perRide ?? Math.max(Math.round(km * 15), 50);
    return { distanceKm: Math.round(km * 10) / 10, ...monthlyQuote(base, { days, roundTrip }) };
}

// Who drives today: the main driver, a cover, or nobody yet.
function todayInfo(sub) {
    const date = nepalDate();
    if (sub.status !== 'active' || !runsOn(sub, date)) return { date, running: false };
    const cover = (sub.dayCovers || []).find((c) => c.date === date);
    if (cover) {
        return { date, running: true, covering: !!cover.coverDriver, finding: !cover.coverDriver, driverId: cover.coverDriver?._id || null, reason: cover.reason };
    }
    return { date, running: true, covering: false, finding: !sub.primaryDriver, driverId: sub.primaryDriver?._id || null };
}

function withToday(sub) {
    const o = sub.toObject();
    const t = todayInfo(sub);
    // Covers set by an admin are often not backups, so look in the covers too.
    const pool = [sub.primaryDriver, ...(sub.backupDrivers || []), ...(sub.dayCovers || []).map((c) => c.coverDriver)].filter(Boolean);
    const d = t.driverId ? pool.find((x) => String(x._id) === String(t.driverId)) : null;
    o.today = { ...t, driver: d ? { _id: d._id, name: d.userId?.name, phone: d.userId?.phone, vehiclePlate: d.vehiclePlate } : null };
    delete o.today.driverId;
    // Upcoming days someone else covers, for the plan page.
    const today = nepalDate();
    o.upcomingCovers = (sub.dayCovers || []).filter((c) => c.date >= today).map((c) => ({ date: c.date, reason: c.reason, covered: !!c.coverDriver }));
    delete o.dayCovers;
    delete o.history;
    return o;
}

const getMySubscriptions = asyncHandler(async (req, res) => {
    const subscriptions = await Subscription.find({ userId: req.user._id })
        .sort({ createdAt: -1 })
        .populate({ path: 'primaryDriver', ...DRIVER_FIELDS })
        .populate({ path: 'backupDrivers', ...DRIVER_FIELDS })
        .populate({ path: 'dayCovers.coverDriver', ...DRIVER_FIELDS });
    return res.status(200).json(new apiResponse(200, subscriptions.map(withToday), 'Subscriptions fetched'));
});

// Price before signing up. Body/query: pickup, dropoff ({address, location}), days, roundTrip.
const quoteSubscription = asyncHandler(async (req, res) => {
    const { pickup, dropoff, days, roundTrip } = req.body || {};
    const quote = await quoteFor(pointOf(pickup, 'Pickup'), pointOf(dropoff, 'Drop-off'), cleanDays(days), roundTrip !== false);
    return res.status(200).json(new apiResponse(200, quote, 'Plan quote'));
});

const createSubscription = asyncHandler(async (req, res) => {
    const {
        purpose = 'other', pickup, dropoff, pickupTime, dropoffTime, days, startDate, months = 1,
        riderName, riderPhone, childAge, schoolName, childPhoto,
    } = req.body || {};

    if (!PURPOSES.includes(purpose)) throw new apiError(400, `Purpose must be one of: ${PURPOSES.join(', ')}`);
    const from = pointOf(pickup, 'Pickup');
    const to = pointOf(dropoff, 'Drop-off');
    if (minutesOf(pickupTime) == null) throw new apiError(400, 'Pick the exact going time (HH:MM)');
    if (dropoffTime && minutesOf(dropoffTime) == null) throw new apiError(400, 'Return time must be HH:MM');
    if (dropoffTime && minutesOf(dropoffTime) <= minutesOf(pickupTime)) throw new apiError(400, 'Return time must be after the going time');
    if (purpose === 'school' && !riderName) throw new apiError(400, "Add the student's name");

    const start = startDate ? new Date(startDate) : new Date();
    if (Number.isNaN(start.getTime())) throw new apiError(400, 'Invalid start date');
    if (nepalDate(start) < nepalDate()) throw new apiError(400, 'Start date cannot be in the past');
    const m = Math.min(Math.max(parseInt(months) || 1, 1), 12);
    const end = new Date(start);
    end.setMonth(end.getMonth() + m);

    const busy = await Subscription.exists({ userId: req.user._id, status: { $in: ['active', 'paused'] }, 'pickup.address': from.address, 'dropoff.address': to.address });
    if (busy) throw new apiError(400, 'You already have a plan for this route');

    const dayList = cleanDays(days);
    const quote = await quoteFor(from, to, dayList, !!dropoffTime);

    const subscription = await Subscription.create({
        userId: req.user._id,
        plan: 'daily',
        purpose,
        vehicleType: PLAN_VEHICLE,
        monthlyPrice: quote.monthlyPrice,
        pickup: from,
        dropoff: to,
        pickupTime,
        dropoffTime: dropoffTime || null,
        days: dayList,
        startDate: start,
        endDate: end,
        riderName: riderName ? String(riderName).slice(0, 80) : null,
        riderPhone: riderPhone ? String(riderPhone).slice(0, 20) : null,
        // Kept for school plans and older screens.
        childName: purpose === 'school' ? riderName : null,
        childAge: purpose === 'school' ? childAge || null : null,
        schoolName: schoolName || (purpose === 'school' ? to.address : null),
        childPhoto: childPhoto || null,
        history: [{ at: new Date(), action: `Signed up: ${from.address} to ${to.address}, ${pickupTime}${dropoffTime ? ` and back ${dropoffTime}` : ''}, Rs ${quote.monthlyPrice}/month`, by: 'passenger', byName: req.user.name || null }],
    });

    await User.findByIdAndUpdate(req.user._id, { subscription: subscription._id, ...(purpose === 'school' ? { userType: 'parent' } : {}) });

    notifyAdmins({
        title: 'New monthly plan needs a driver',
        body: `${from.address} to ${to.address}, ${pickupTime}${dropoffTime ? ` and back ${dropoffTime}` : ''}. Rs ${quote.monthlyPrice}/month.`,
        refId: subscription._id,
    }).catch(() => {});

    return res.status(201).json(new apiResponse(201, { ...subscription.toObject(), quote }, 'Plan created. We will assign a Tempu driver soon.'));
});

const getSubscriptionById = asyncHandler(async (req, res) => {
    const subscription = await Subscription.findOne({ _id: req.params.id, userId: req.user._id })
        .populate({ path: 'primaryDriver', ...DRIVER_FIELDS })
        .populate({ path: 'backupDrivers', ...DRIVER_FIELDS })
        .populate({ path: 'dayCovers.coverDriver', ...DRIVER_FIELDS });
    if (!subscription) throw new apiError(404, 'Subscription not found');
    return res.status(200).json(new apiResponse(200, withToday(subscription), 'Subscription fetched'));
});

const cancelSubscription = asyncHandler(async (req, res) => {
    const subscription = await Subscription.findOne({ _id: req.params.id, userId: req.user._id });
    if (!subscription) throw new apiError(404, 'Subscription not found');
    if (subscription.status === 'cancelled') throw new apiError(400, 'Already cancelled');

    subscription.status = 'cancelled';
    addHistory(subscription, { action: 'Cancelled by the passenger', by: 'passenger', byName: req.user.name || null });
    await subscription.save();
    return res.status(200).json(new apiResponse(200, subscription, 'Subscription cancelled'));
});

const pauseSubscription = asyncHandler(async (req, res) => {
    const subscription = await Subscription.findOne({ _id: req.params.id, userId: req.user._id });
    if (!subscription) throw new apiError(404, 'Subscription not found');
    if (subscription.status !== 'active') throw new apiError(400, 'Only active subscriptions can be paused');

    subscription.status = 'paused';
    addHistory(subscription, { action: 'Paused by the passenger', by: 'passenger', byName: req.user.name || null });
    await subscription.save();
    return res.status(200).json(new apiResponse(200, subscription, 'Subscription paused'));
});

const resumeSubscription = asyncHandler(async (req, res) => {
    const subscription = await Subscription.findOne({ _id: req.params.id, userId: req.user._id });
    if (!subscription) throw new apiError(404, 'Subscription not found');
    if (subscription.status !== 'paused') throw new apiError(400, 'Only paused subscriptions can be resumed');

    subscription.status = 'active';
    addHistory(subscription, { action: 'Resumed by the passenger', by: 'passenger', byName: req.user.name || null });
    await subscription.save();
    return res.status(200).json(new apiResponse(200, subscription, 'Subscription resumed'));
});

export { getMySubscriptions, quoteSubscription, createSubscription, getSubscriptionById, cancelSubscription, pauseSubscription, resumeSubscription };
