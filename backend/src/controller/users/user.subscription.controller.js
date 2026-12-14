// Passenger side of monthly plans (Tempu only): a regular route such as home
// to school, work or hospital at fixed times. An admin assigns the driver.
import { Subscription } from '../../models/subscription.model.js';
import { Driver } from '../../models/driver.model.js';
import { Document } from '../../models/doeument.model.js';
import { Review } from '../../models/review.model.js';
import { levelFor } from '../../utils/levels.js';
import { standbySettings } from '../../utils/standby.js';
import mongoose from 'mongoose';
import { User } from '../../models/user.model.js';
import { Pricing } from '../../models/pricing.model.js';
import { apiError } from '../../utils/apiError.js';
import { apiResponse } from '../../utils/apiResponse.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { metresBetween } from '../../config/dispatch.js';
import { computeStandardFare, MAX_TRIP_KM } from '../../utils/fareCalc.js';
import {
    PLAN_VEHICLE, minutesOf, nepalDate, runsOn, monthlyQuote, cleanDays, addHistory,
    isDateString, nepalNow, checkSkip, skippedLegs, skipLegs, legsOf, minutesUntil, shiftEnd, DRIVER_LATE_MIN,
} from '../../utils/subscriptionMatch.js';
import { notifyAdmins, notifyDriver } from '../../utils/subscriptionCover.js';
import { buildTrips, legState, logOf, riderView } from '../../utils/sharedTrips.js';
import { DriverAvailability } from '../../models/driverAvaibility.mdoel.js';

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

const LEG_WORD = { go: 'going', return: 'return', both: 'whole day' };
const SKIP_REASON = { sick: 'sick', holiday: 'on holiday', other: 'not riding' };

// Who drives the plan on a date: a cover if there is one, else the main driver.
function driverOn(plan, date) {
    const cover = (plan.dayCovers || []).find((c) => c.date === date);
    const d = cover ? cover.coverDriver : plan.primaryDriver;
    return d?._id || d || null;
}

function withToday(sub) {
    const o = sub.toObject();
    const t = todayInfo(sub);
    // Skips and no-shows for today, and which rides can be reported as
    // "driver didn't come" (15 min after the time, not skipped, not reported).
    const now = nepalNow();
    if (t.running) {
        const skipped = skippedLegs(sub, t.date);
        const reported = (sub.noShows || []).filter((n) => n.date === t.date).map((n) => n.leg);
        t.skipped = skipped;
        t.skipReason = (sub.skips || []).find((x) => x.date === t.date)?.reason || null;
        t.driverLateLegs = (t.driverId || sub.primaryDriver) ? legsOf(sub).filter((l) => !skipped.includes(l) && !reported.includes(l) && minutesUntil(sub, t.date, l, now) <= -DRIVER_LATE_MIN) : [];
        t.noShows = (sub.noShows || []).filter((n) => n.date === t.date).map((n) => ({ leg: n.leg, who: n.who }));
    }
    // Covers set by an admin are often not backups, so look in the covers too.
    const pool = [sub.primaryDriver, ...(sub.backupDrivers || []), ...(sub.dayCovers || []).map((c) => c.coverDriver)].filter(Boolean);
    const d = t.driverId ? pool.find((x) => String(x._id) === String(t.driverId)) : null;
    o.today = { ...t, driver: d ? { _id: d._id, name: d.userId?.name, phone: d.userId?.phone, vehiclePlate: d.vehiclePlate } : null };
    delete o.today.driverId;
    // Upcoming days someone else covers, for the plan page.
    const today = nepalDate();
    o.upcomingCovers = (sub.dayCovers || []).filter((c) => c.date >= today).map((c) => ({ date: c.date, reason: c.reason, covered: !!c.coverDriver }));
    o.upcomingSkips = (sub.skips || []).filter((x) => x.date >= today).sort((a, b) => (a.date < b.date ? -1 : 1))
        .map((x) => ({ date: x.date, legs: x.legs, reason: x.reason, extended: x.extended }));
    o.counts = {
        skipped: (sub.skips || []).length,
        riderNoShows: (sub.noShows || []).filter((n) => n.who === 'rider').length,
        driverNoShows: (sub.noShows || []).filter((n) => n.who === 'driver').length,
    };
    delete o.dayCovers;
    delete o.history;
    delete o.skips;
    delete o.noShows;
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

    await notifyAdmins({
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

// "No ride that day" (sick, holiday...). At least 1 hour before the ride.
// A whole day skipped in time adds a day to the plan, up to 4 a month.
const skipDay = asyncHandler(async (req, res) => {
    const plan = await Subscription.findOne({ _id: req.params.id, userId: req.user._id });
    if (!plan) throw new apiError(404, 'Subscription not found');
    const date = isDateString(req.body?.date) ? req.body.date : nepalDate();
    if (date < nepalDate()) throw new apiError(400, 'That day has passed');
    const legs = ['both', 'go', 'return'].includes(req.body?.legs) ? req.body.legs : 'both';
    const reason = ['sick', 'holiday', 'other'].includes(req.body?.reason) ? req.body.reason : 'other';
    if ((plan.skips || []).some((x) => x.date === date)) throw new apiError(400, 'That day is already skipped. Undo it first to change it.');

    const check = checkSkip(plan, date, legs);
    if (!check.ok) throw new apiError(400, check.error);
    plan.skips.push({ date, legs: check.legs, reason, extended: check.extend });
    if (check.extend) shiftEnd(plan, 1);
    const who = plan.riderName || plan.childName || req.user.name || 'The rider';
    addHistory(plan, {
        action: `${date}: skipped ${LEG_WORD[check.legs]} (${SKIP_REASON[reason]})${check.extend ? ', plan extended 1 day' : check.whole ? ', no day added (4 this month already)' : ''}`,
        by: 'passenger', byName: req.user.name || null,
    });
    await plan.save();

    const driverId = driverOn(plan, date);
    if (driverId) {
        await notifyDriver(driverId, 'No monthly ride', `${who} is ${SKIP_REASON[reason]}: no ${check.legs === 'both' ? '' : `${LEG_WORD[check.legs]} `}ride on ${date}.`, plan._id);
    }
    const msg = check.extend ? 'Skipped. Your plan now ends a day later.'
        : check.whole ? 'Skipped. You have used this month\'s 4 free days, so no day is added.'
            : 'Skipped. Only whole days are added back to the plan.';
    return res.status(200).json(new apiResponse(200, { date, legs: check.legs, extended: check.extend }, msg));
});

// Undo a skip, until 1 hour before the ride.
const unskipDay = asyncHandler(async (req, res) => {
    const plan = await Subscription.findOne({ _id: req.params.id, userId: req.user._id });
    if (!plan) throw new apiError(404, 'Subscription not found');
    const date = isDateString(req.query?.date) ? req.query.date : nepalDate();
    const skip = (plan.skips || []).find((x) => x.date === date);
    if (!skip) throw new apiError(404, 'That day is not skipped');
    const late = skipLegs(plan, skip.legs).find((l) => minutesUntil(plan, date, l) < 60);
    if (late) throw new apiError(400, 'Too late to undo: the driver has been told. Call them instead.');
    plan.skips = plan.skips.filter((x) => x.date !== date);
    if (skip.extended) shiftEnd(plan, -1);
    addHistory(plan, { action: `${date}: skip undone, riding as usual`, by: 'passenger', byName: req.user.name || null });
    await plan.save();
    const driverId = driverOn(plan, date);
    if (driverId) await notifyDriver(driverId, 'Monthly ride is back on', `${plan.riderName || plan.childName || 'The rider'} is riding on ${date} after all.`, plan._id);
    return res.status(200).json(new apiResponse(200, { date }, 'Skip undone'));
});

// Too many "driver didn't come" reports this month: off monthly work for a while.
async function strikeCheck(driverId, date) {
    const cfg = await standbySettings();
    const month = date.slice(0, 7);
    const [row] = await Subscription.aggregate([
        { $unwind: '$noShows' },
        { $match: { 'noShows.who': 'driver', 'noShows.driver': new mongoose.Types.ObjectId(String(driverId)), 'noShows.date': { $regex: `^${month}` } } },
        { $count: 'n' },
    ]);
    const strikes = row?.n || 0;
    if (strikes < cfg.strikeLimit) return strikes;
    const until = new Date(Date.now() + cfg.suspendDays * 864e5);
    const d = await Driver.findByIdAndUpdate(driverId, { $set: { 'subscriptionWork.suspendedUntil': until } }, { new: true }).populate('userId', 'name');
    await notifyDriver(driverId, 'Monthly work paused', `You missed ${strikes} monthly rides this month without notice, so you're off monthly work until ${until.toISOString().slice(0, 10)}. Normal rides are not affected.`);
    await notifyAdmins({ title: 'Monthly driver suspended', body: `${d?.userId?.name || 'A driver'} missed ${strikes} monthly rides this month and is off monthly work for ${cfg.suspendDays} days. Their plans need new drivers.`, refId: driverId, link: '/subscriptions' });
    return strikes;
}

// "Driver didn't come": 15 min after the ride time, today only. Admins are
// told and the plan gets a free day.
const reportDriverNoShow = asyncHandler(async (req, res) => {
    const plan = await Subscription.findOne({ _id: req.params.id, userId: req.user._id }).populate({ path: 'primaryDriver', select: 'userId', populate: { path: 'userId', select: 'name' } });
    if (!plan) throw new apiError(404, 'Subscription not found');
    const date = nepalDate();
    const leg = req.body?.leg === 'return' ? 'return' : 'go';
    if (plan.status !== 'active' || !runsOn(plan, date) || !legsOf(plan).includes(leg)) throw new apiError(400, 'There is no such ride today');
    if (skippedLegs(plan, date).includes(leg)) throw new apiError(400, 'You skipped this ride');
    if ((plan.noShows || []).some((n) => n.date === date && n.leg === leg)) throw new apiError(400, 'Already reported');
    if (minutesUntil(plan, date, leg) > -DRIVER_LATE_MIN) throw new apiError(400, `Please wait until ${DRIVER_LATE_MIN} minutes after the ride time`);

    const driverId = driverOn(plan, date);
    const driver = driverId ? await Driver.findById(driverId).populate('userId', 'name') : null;
    const name = driver?.userId?.name || 'No driver';
    plan.noShows.push({ date, leg, who: 'driver', driver: driverId });
    shiftEnd(plan, 1);
    addHistory(plan, { action: `${date}: driver ${name} didn't come (${LEG_WORD[leg]} ride). Plan extended 1 day`, by: 'passenger', byName: req.user.name || null });
    await plan.save();
    await notifyAdmins({
        title: 'Monthly driver did not come',
        body: `${plan.riderName || plan.childName || req.user.name}: ${name} didn't come for the ${LEG_WORD[leg]} ride (${plan.pickup.address} to ${plan.dropoff.address}).`,
        refId: plan._id,
    });
    if (driverId) await strikeCheck(driverId, date);
    if (driverId) await notifyDriver(driverId, 'Missed monthly ride', `The rider says you didn't come for the ${LEG_WORD[leg]} ride today. The office has been told.`, plan._id);
    return res.status(200).json(new apiResponse(200, { date, leg }, 'Sorry about that. The office has been told and your plan gets a free day.'));
});

const DOC_LABELS = {
    profile_photo: 'Profile photo',
    driving_license: 'Driving licence',
    police_clearance: 'Police report (character certificate)',
    citizenship: 'Citizenship',
    bluebook: 'Bluebook (vehicle registration)',
    insurance: 'Vehicle insurance',
    vehicle_front: 'Vehicle front',
    vehicle_back: 'Vehicle back',
    vehicle_left: 'Vehicle left side',
    vehicle_right: 'Vehicle right side',
    vehicle_photo: 'Vehicle photo',
    vehicle_registration: 'Vehicle registration',
    vehicle_plate_back: 'Number plate',
};
const DOC_ORDER = ['police_clearance', 'driving_license', 'citizenship', 'bluebook', 'insurance'];
const VEHICLE_SIDES = ['vehicle_front', 'vehicle_back', 'vehicle_left', 'vehicle_right', 'vehicle_photo', 'vehicle_plate_back'];
// The citizenship card carries the driver's national ID details, so riders
// see only that Tempu checked it, not the card itself.
const PRIVATE_DOCS = new Set(['citizenship']);

// Full profile of a driver on the passenger's own plan (main, backup or a
// day's cover): who they are, their vehicle, Tempu-checked documents with the
// police report, and what other riders said.
const getPlanDriverProfile = asyncHandler(async (req, res) => {
    const plan = await Subscription.findOne({ _id: req.params.id, userId: req.user._id });
    if (!plan) throw new apiError(404, 'Subscription not found');
    const id = String(req.params.driverId);
    let role = null;
    if (String(plan.primaryDriver) === id) role = 'main';
    else if ((plan.backupDrivers || []).some((b) => String(b) === id)) role = 'backup';
    else if ((plan.dayCovers || []).some((c) => String(c.coverDriver) === id)) role = 'cover';
    if (!role) throw new apiError(403, 'This driver is not on your plan');

    const driver = await Driver.findById(id).populate('userId', 'name phone avatarUrl gender createdAt');
    if (!driver) throw new apiError(404, 'Driver not found');

    // Newest upload of each type.
    const docs = await Document.find({ driverId: driver._id }).sort({ createdAt: -1 }).lean();
    const latest = {};
    for (const d of docs) if (!latest[d.type]) latest[d.type] = d;
    const now = Date.now();
    const docOut = (d) => {
        const approved = d.status === 'approved';
        const expired = d.isExpired || (d.expiresAt && new Date(d.expiresAt).getTime() < now);
        return {
            type: d.type,
            label: DOC_LABELS[d.type] || d.type,
            status: expired ? 'expired' : d.status,
            verifiedAt: approved ? d.verifiedAt : null,
            expiresAt: d.expiresAt || null,
            // Only checked documents can be opened, and never the citizenship card.
            url: approved && !PRIVATE_DOCS.has(d.type) ? d.fileUrl : null,
            isPdf: d.mimeType === 'application/pdf' || /\.pdf($|\?)/i.test(d.fileUrl || ''),
            private: PRIVATE_DOCS.has(d.type),
        };
    };
    const documents = DOC_ORDER.map((t) => (latest[t] ? docOut(latest[t]) : { type: t, label: DOC_LABELS[t], status: 'missing', url: null }));
    const photos = VEHICLE_SIDES.filter((t) => latest[t]?.status === 'approved').map((t) => ({ side: DOC_LABELS[t], url: latest[t].fileUrl }));
    const photo = latest.profile_photo?.status === 'approved' ? latest.profile_photo.fileUrl : driver.userId?.avatarUrl || null;

    const reviews = await Review.find({ toDriver: driver._id, reviewType: 'rider_to_driver' }).sort({ createdAt: -1 }).limit(30).lean();
    const tagCounts = {};
    reviews.forEach((r) => (r.tags || []).forEach((t) => { tagCounts[t] = (tagCounts[t] || 0) + 1; }));
    const licence = String(driver.licenseNumber || '');

    return res.status(200).json(new apiResponse(200, {
        _id: driver._id,
        role,
        name: driver.userId?.name || 'Driver',
        phone: driver.userId?.phone || null,
        gender: driver.userId?.gender || null,
        photo,
        memberSince: driver.createdAt,
        approved: driver.status === 'approved',
        level: levelFor(driver.totalRides),
        rating: driver.rating || 0,
        totalRatings: driver.totalRatings || 0,
        totalRides: driver.totalRides || 0,
        cancelledRides: driver.cancelledRides || 0,
        vehicle: {
            type: driver.vehicleType, plate: driver.vehiclePlate, model: driver.vehicleModel,
            color: driver.vehicleColor, year: driver.vehicleYear, photos,
        },
        licence: {
            number: licence.length > 4 ? `${'•'.repeat(Math.min(licence.length - 4, 6))}${licence.slice(-4)}` : licence || null,
            expiry: driver.licenseExpiry || null,
            expired: driver.licenseExpiry ? new Date(driver.licenseExpiry).getTime() < now : false,
        },
        documents,
        onThisPlan: {
            missedRides: (plan.noShows || []).filter((n) => n.who === 'driver' && String(n.driver) === id).length,
            daysCovered: (plan.dayCovers || []).filter((c) => String(c.coverDriver) === id).length,
        },
        reviews: {
            topTags: Object.entries(tagCounts).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([tag, n]) => ({ tag, n })),
            recent: reviews.slice(0, 10).map((r) => ({ rating: r.rating, tags: r.tags || [], comment: r.comment || null, at: r.createdAt })),
        },
    }, 'Driver profile'));
});

// Live view for the parent / passenger: today's driver, where they are, how
// many stops before this rider, arrival times, picked up / dropped. Other
// riders sharing the vehicle are only counted, never named.
const getPlanLive = asyncHandler(async (req, res) => {
    const plan = await Subscription.findOne({ _id: req.params.id, userId: req.user._id });
    if (!plan) throw new apiError(404, 'Subscription not found');
    const date = nepalDate();
    const base = { date, rideToday: false };
    if (plan.status !== 'active' || !runsOn(plan, date)) return res.status(200).json(new apiResponse(200, base, 'No ride today'));
    const cover = (plan.dayCovers || []).find((c) => c.date === date);
    const driverId = cover ? cover.coverDriver : plan.primaryDriver;
    const legs = legsOf(plan).map((leg) => {
        const log = logOf(plan, date, leg);
        return { leg, time: leg === 'go' ? plan.pickupTime : plan.dropoffTime, state: legState(plan, date, leg), pickedAt: log?.pickedAt || null, droppedAt: log?.droppedAt || null };
    });
    // The ride to show: the first not finished, else the last.
    const current = legs.find((l) => l.state === 'waiting' || l.state === 'picked') || legs[legs.length - 1];
    if (!driverId) return res.status(200).json(new apiResponse(200, { ...base, rideToday: true, legs, current, driver: null }, 'No driver yet'));

    const driver = await Driver.findById(driverId).populate('userId', 'name phone avatarUrl');
    // Every plan this driver drives today, to place this rider in the trip.
    const off = await DriverAvailability.exists({ driverId, date: new Date(`${date}T00:00:00Z`), isAvailable: false });
    const theirs = await Subscription.find({
        status: 'active',
        $or: [{ primaryDriver: driverId }, { 'dayCovers.coverDriver': driverId }],
    });
    const today = theirs.filter((p) => {
        if (!runsOn(p, date)) return false;
        const c = (p.dayCovers || []).find((x) => x.date === date);
        return c ? String(c.coverDriver) === String(driverId) : (String(p.primaryDriver) === String(driverId) && !off);
    });
    const loc = driver?.currentLocation?.coordinates;
    const located = Array.isArray(loc) && (loc[0] || loc[1]);
    const trips = buildTrips(today, date, located ? loc : null);
    const view = current && ['waiting', 'picked'].includes(current.state) ? riderView(trips, plan._id, current.leg) : null;
    const fresh = driver?.lastActiveAt && Date.now() - new Date(driver.lastActiveAt).getTime() < 5 * 60 * 1000;
    return res.status(200).json(new apiResponse(200, {
        ...base,
        rideToday: true,
        legs,
        current,
        trip: view,
        driver: driver ? {
            _id: driver._id,
            name: driver.userId?.name,
            phone: driver.userId?.phone,
            avatarUrl: driver.userId?.avatarUrl,
            vehiclePlate: driver.vehiclePlate,
            vehicleModel: driver.vehicleModel,
            cover: !!cover,
            location: located && fresh ? { lat: loc[1], lng: loc[0], at: driver.lastActiveAt } : null,
        } : null,
        pickup: { address: plan.pickup.address, lat: plan.pickup.location.coordinates[1], lng: plan.pickup.location.coordinates[0] },
        dropoff: { address: plan.dropoff.address, lat: plan.dropoff.location.coordinates[1], lng: plan.dropoff.location.coordinates[0] },
    }, 'Live'));
});

export { skipDay, unskipDay, reportDriverNoShow, getPlanDriverProfile, getPlanLive };
export { getMySubscriptions, quoteSubscription, createSubscription, getSubscriptionById, cancelSubscription, pauseSubscription, resumeSubscription };
