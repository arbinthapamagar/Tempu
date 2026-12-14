// Driver side of monthly school plans: sign up with preferred areas and free
// times, see the day's runs, and call in sick (a backup covers the day).
import { Driver } from '../../models/driver.model.js';
import { Subscription } from '../../models/subscription.model.js';
import { DriverAvailability } from '../../models/driverAvaibility.mdoel.js';
import { apiError } from '../../utils/apiError.js';
import { apiResponse } from '../../utils/apiResponse.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { nepalDate, isDateString, minutesOf, runsOn, PLAN_VEHICLE, skippedLegs, legsOf, minutesUntil, nepalNow, addHistory } from '../../utils/subscriptionMatch.js';
import { coverDay, uncoverDay, notifyParent, notifyDriver, notifyAdmins } from '../../utils/subscriptionCover.js';
import { StandbyDuty } from '../../models/standbyDuty.model.js';
import { releaseStandby, standbySettings } from '../../utils/standby.js';
import { SupportTicket } from '../../models/supportTicket.model.js';
import { getSupportSettings } from '../../models/supportSettings.model.js';
import { autoAssignTicket } from '../../utils/supportAssign.js';
import { buildTrips, logOf } from '../../utils/sharedTrips.js';

// Leave must be applied this many days ahead. Sooner (sudden sickness) goes
// through emergency support, and an admin picks the cover.
export const LEAVE_NOTICE_DAYS = 5;
function earliestLeave() {
    return nepalDate(new Date(Date.now() + LEAVE_NOTICE_DAYS * 864e5));
}

const OFF_REASONS = ['sick', 'personal', 'vehicle_issue', 'other'];

async function myDriver(req) {
    const driver = await Driver.findOne({ userId: req.user._id });
    if (!driver) throw new apiError(404, 'Driver profile not found');
    return driver;
}

function placeOut(p) {
    const c = p?.location?.coordinates;
    return c && c.length === 2 ? { name: p.name || '', lat: c[1], lng: c[0] } : null;
}

function settingsOut(driver) {
    const w = driver.subscriptionWork || {};
    return {
        enabled: !!w.enabled,
        routes: (w.routes || []).map((r) => ({
            label: r.label,
            from: placeOut(r.from),
            to: placeOut(r.to),
            radiusKm: r.radiusKm,
        })),
        slots: (w.slots || []).map((s) => ({ start: s.start, end: s.end })),
        maxRiders: w.maxRiders || 4,
        // Sign-up uses the vehicle already on the driver profile.
        vehicle: {
            type: driver.vehicleType,
            plate: driver.vehiclePlate,
            model: driver.vehicleModel,
            color: driver.vehicleColor,
        },
        approved: driver.status === 'approved',
        eligible: driver.vehicleType === PLAN_VEHICLE,
    };
}

function placeIn(p, what, required) {
    if (!p && !required) return undefined;
    const lat = Number(p?.lat);
    const lng = Number(p?.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
        throw new apiError(400, `${what} needs a location on the map`);
    }
    return { name: String(p.name || '').slice(0, 80), location: { type: 'Point', coordinates: [lng, lat] } };
}

const getSubscriptionSettings = asyncHandler(async (req, res) => {
    const driver = await myDriver(req);
    return res.status(200).json(new apiResponse(200, settingsOut(driver), 'Subscription settings'));
});

const updateSubscriptionSettings = asyncHandler(async (req, res) => {
    const driver = await myDriver(req);
    const { enabled, routes = [], slots = [], maxRiders } = req.body || {};

    if (enabled && driver.vehicleType !== PLAN_VEHICLE) {
        throw new apiError(400, 'Monthly plans are for Tempu drivers only');
    }

    if (!Array.isArray(routes) || routes.length > 5) throw new apiError(400, 'Add up to 5 preferred routes');
    const cleanRoutes = routes.map((r, i) => {
        const from = placeIn(r.from, `Route ${i + 1} start`, true);
        const to = placeIn(r.to, `Route ${i + 1} end`, false);
        const radius = Number(r.radiusKm) || 2;
        return {
            label: String(r.label || [from.name, to?.name].filter(Boolean).join(' to ') || `Route ${i + 1}`).slice(0, 60),
            from,
            ...(to ? { to } : {}),
            radiusKm: Math.min(Math.max(radius, 0.5), 10),
        };
    });

    if (!Array.isArray(slots) || slots.length > 6) throw new apiError(400, 'Add up to 6 time slots');
    const cleanSlots = slots.map((s, i) => {
        const a = minutesOf(s.start);
        const b = minutesOf(s.end);
        if (a == null || b == null || a >= b) throw new apiError(400, `Time slot ${i + 1} needs a start before its end (HH:MM)`);
        return { start: s.start, end: s.end };
    });

    if (enabled && cleanRoutes.length === 0) throw new apiError(400, 'Add at least one preferred route to sign up');

    driver.subscriptionWork = {
        enabled: !!enabled,
        routes: cleanRoutes,
        slots: cleanSlots,
        maxRiders: Math.min(Math.max(parseInt(maxRiders) || 4, 1), 10),
    };
    await driver.save();
    return res.status(200).json(new apiResponse(200, settingsOut(driver), 'Subscription settings saved'));
});

// The plans this driver runs on a date: their own (unless they're off) plus
// any they cover for someone else.
const getSubscriptionRuns = asyncHandler(async (req, res) => {
    const driver = await myDriver(req);
    const date = isDateString(req.query.date) ? req.query.date : nepalDate();

    const off = await DriverAvailability.findOne({ driverId: driver._id, date: new Date(`${date}T00:00:00Z`), isAvailable: false });

    const plans = await Subscription.find({
        status: 'active',
        startDate: { $lte: new Date(`${date}T23:59:59Z`) },
        endDate: { $gte: new Date(`${date}T00:00:00Z`) },
        $or: [{ primaryDriver: driver._id }, { 'dayCovers.coverDriver': driver._id }],
    }).populate('userId', 'name phone');

    const runs = [];
    const mineToday = [];
    for (const p of plans) {
        if (!runsOn(p, date)) continue;
        const cover = (p.dayCovers || []).find((c) => c.date === date);
        const mine = String(p.primaryDriver) === String(driver._id);
        let role = null;
        if (cover && String(cover.coverDriver) === String(driver._id)) role = 'cover';
        else if (mine && !cover && !off) role = 'main';
        if (!role) continue;
        mineToday.push(p);
        runs.push({
            subscriptionId: p._id,
            role,
            purpose: p.purpose || 'school',
            riderName: p.riderName || p.childName || p.userId?.name,
            riderPhone: p.riderPhone || null,
            childAge: p.childAge,
            childPhoto: p.childPhoto,
            placeName: p.schoolName,
            pickup: { address: p.pickup.address, lat: p.pickup.location.coordinates[1], lng: p.pickup.location.coordinates[0] },
            dropoff: { address: p.dropoff.address, lat: p.dropoff.location.coordinates[1], lng: p.dropoff.location.coordinates[0] },
            goTime: p.pickupTime,
            returnTime: p.dropoffTime,
            booker: { name: p.userId?.name, phone: p.userId?.phone },
            // Rides the passenger said "no ride" for, and rides already
            // marked "rider didn't come".
            skipped: skippedLegs(p, date),
            skipReason: (p.skips || []).find((x) => x.date === date)?.reason || null,
            riderNoShow: (p.noShows || []).filter((n) => n.date === date && n.who === 'rider').map((n) => n.leg),
        });
    }
    runs.sort((a, b) => (minutesOf(a.goTime) ?? 9999) - (minutesOf(b.goTime) ?? 9999));
    // Shared trips with the pickup order, from where the driver is now.
    const qLat = parseFloat(req.query.lat);
    const qLng = parseFloat(req.query.lng);
    const loc = driver.currentLocation?.coordinates;
    const start = Number.isFinite(qLat) && Number.isFinite(qLng) ? [qLng, qLat]
        : (Array.isArray(loc) && (loc[0] || loc[1]) ? loc : null);
    const trips = buildTrips(mineToday, date, start);

    const duty = await StandbyDuty.findOne({ date, driverId: driver._id }).lean();
    const cfg = await standbySettings();
    const support = await getSupportSettings();
    return res.status(200).json(new apiResponse(200, {
        date,
        off: !!off,
        offReason: off?.unavailableReason || null,
        runs,
        trips,
        standby: duty ? { areaName: duty.areaName, status: duty.status, fee: duty.fee || cfg.fee } : null,
        leave: { minDays: LEAVE_NOTICE_DAYS, earliestDate: earliestLeave() },
        emergencyPhone: support.monthlyEmergencyPhone || null,
    }, 'Subscription runs'));
});

// "I'm sick today": mark the day off and hand each plan to a backup.
const reportDayOff = asyncHandler(async (req, res) => {
    const driver = await myDriver(req);
    const date = isDateString(req.body?.date) ? req.body.date : nepalDate();
    if (date < earliestLeave()) {
        throw new apiError(400, `Leave must be applied at least ${LEAVE_NOTICE_DAYS} days ahead (from ${earliestLeave()}). For sudden sickness or an emergency, contact monthly emergency support.`);
    }
    const reason = OFF_REASONS.includes(req.body?.reason) ? req.body.reason : 'sick';

    await DriverAvailability.findOneAndUpdate(
        { driverId: driver._id, date: new Date(`${date}T00:00:00Z`) },
        { $set: { isAvailable: false, unavailableReason: reason } },
        { upsert: true, new: true },
    );
    await releaseStandby(driver._id, date, { notify: (id, t, b) => notifyDriver(id, t, b) });
    const result = await coverDay(driver, date, reason);
    return res.status(200).json(new apiResponse(200, { date, reason, ...result }, 'Day off saved'));
});

// "I'm better": take the day back if nobody else has started covering it.
const cancelDayOff = asyncHandler(async (req, res) => {
    const driver = await myDriver(req);
    const date = isDateString(req.query?.date) ? req.query.date : nepalDate();
    if (date < nepalDate()) throw new apiError(400, 'That day has passed');
    await DriverAvailability.deleteOne({ driverId: driver._id, date: new Date(`${date}T00:00:00Z`) });
    const restored = await uncoverDay(driver, date);
    return res.status(200).json(new apiResponse(200, { date, restored }, 'Back on for the day'));
});

// "Rider didn't come": from the ride time on, today only. The day counts as
// used and the passenger is told.
const reportRiderNoShow = asyncHandler(async (req, res) => {
    const driver = await myDriver(req);
    const date = nepalDate();
    const leg = req.body?.leg === 'return' ? 'return' : 'go';
    const plan = await Subscription.findById(req.body?.subscriptionId);
    if (!plan || plan.status !== 'active' || !runsOn(plan, date) || !legsOf(plan).includes(leg)) throw new apiError(404, 'No such ride today');
    const cover = (plan.dayCovers || []).find((c) => c.date === date);
    const drives = cover ? cover.coverDriver : plan.primaryDriver;
    if (String(drives) !== String(driver._id)) throw new apiError(403, 'This is not your ride today');
    if (skippedLegs(plan, date).includes(leg)) throw new apiError(400, 'The rider already skipped this ride');
    if ((plan.noShows || []).some((n) => n.date === date && n.leg === leg)) throw new apiError(400, 'Already reported');
    if (minutesUntil(plan, date, leg, nepalNow()) > 0) throw new apiError(400, 'You can report this from the ride time');

    const name = (await Driver.findById(driver._id).populate('userId', 'name'))?.userId?.name || 'The driver';
    plan.noShows.push({ date, leg, who: 'rider', driver: driver._id });
    addHistory(plan, { action: `${date}: rider didn't come for the ${leg === 'go' ? 'going' : 'return'} ride (reported by ${name})`, by: 'driver', byName: name });
    await plan.save();
    await notifyParent(plan, 'Missed monthly ride', `${name} waited but ${plan.riderName || plan.childName || 'the rider'} didn't come for the ${leg === 'go' ? 'going' : 'return'} ride today. Use "Skip a day" next time so the day is added back.`);
    return res.status(200).json(new apiResponse(200, { date, leg }, 'Saved. The passenger has been told.'));
});

// Driver marks a rider picked up or dropped; the parent is told at once.
const markRideStop = asyncHandler(async (req, res) => {
    const driver = await myDriver(req);
    const date = nepalDate();
    const leg = req.body?.leg === 'return' ? 'return' : 'go';
    const action = req.body?.action;
    if (!['picked', 'dropped'].includes(action)) throw new apiError(400, 'action must be picked or dropped');
    const plan = await Subscription.findById(req.body?.subscriptionId);
    if (!plan || plan.status !== 'active' || !runsOn(plan, date) || !legsOf(plan).includes(leg)) throw new apiError(404, 'No such ride today');
    const cover = (plan.dayCovers || []).find((c) => c.date === date);
    const drives = cover ? cover.coverDriver : plan.primaryDriver;
    if (String(drives) !== String(driver._id)) throw new apiError(403, 'This is not your ride today');
    if (skippedLegs(plan, date).includes(leg)) throw new apiError(400, 'The rider skipped this ride');
    let log = logOf(plan, date, leg);
    if (!log) {
        plan.rideLog.push({ date, leg, driver: driver._id });
        log = plan.rideLog[plan.rideLog.length - 1];
    }
    if (action === 'dropped' && !log.pickedAt) log.pickedAt = new Date();
    if (action === 'picked' && log.pickedAt) throw new apiError(400, 'Already picked up');
    if (action === 'dropped' && log.droppedAt) throw new apiError(400, 'Already dropped');
    log[action === 'picked' ? 'pickedAt' : 'droppedAt'] = new Date();
    plan.markModified('rideLog');
    await plan.save();
    const who = plan.riderName || plan.childName || 'Your rider';
    const time = new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kathmandu' });
    const where = leg === 'go' ? (plan.schoolName || plan.dropoff.address) : plan.pickup.address;
    await notifyParent(plan,
        action === 'picked' ? `${who} is on the way` : `${who} has arrived`,
        action === 'picked' ? `Picked up at ${time}. Track the ride live in My plan.` : `Dropped at ${where} at ${time}.`);
    return res.status(200).json(new apiResponse(200, { date, leg, pickedAt: log.pickedAt, droppedAt: log.droppedAt }, action === 'picked' ? 'Picked up' : 'Dropped'));
});

// Emergency leave (sooner than 5 days, e.g. sick today): opens a priority
// support ticket. Support calls the driver back and an admin picks covers.
const sendEmergency = asyncHandler(async (req, res) => {
    const driver = await myDriver(req);
    const date = isDateString(req.body?.date) ? req.body.date : nepalDate();
    if (date < nepalDate()) throw new apiError(400, 'That day has passed');
    const reason = OFF_REASONS.includes(req.body?.reason) ? req.body.reason : 'sick';
    const note = String(req.body?.message || '').trim().slice(0, 500);
    const user = await Driver.findById(driver._id).populate('userId', 'name phone');
    const name = user?.userId?.name || 'Driver';
    const plans = await Subscription.countDocuments({ status: 'active', primaryDriver: driver._id });

    const open = await SupportTicket.findOne({ driverId: driver._id, isEmergency: true, 'subscriptionEmergency.date': date, status: { $in: ['open', 'in_progress'] } });
    if (open) throw new apiError(400, 'You already sent an emergency request for that day. Support will call you.');
    const reasonText = { sick: 'sick', personal: 'personal emergency', vehicle_issue: 'vehicle problem', other: 'emergency' }[reason];
    const ticket = await SupportTicket.create({
        userId: req.user._id,
        driverId: driver._id,
        subject: `EMERGENCY: monthly driver ${name} can't drive on ${date}`,
        category: 'subscription_issue',
        priority: 'emergency',
        isEmergency: true,
        subscriptionEmergency: { date, reason, driverId: driver._id, handled: false },
        messages: [{
            senderId: req.user._id,
            senderType: 'user',
            message: `I can't drive my monthly rides on ${date} (${reasonText}).${note ? ` ${note}` : ''} Phone: ${user?.userId?.phone || '-'}. Active monthly plans: ${plans}.`,
        }],
    });
    autoAssignTicket(ticket._id).catch(() => {});
    await notifyAdmins({
        title: 'Emergency: monthly driver off',
        body: `${name} can't drive on ${date} (${reasonText}). Call them and pick cover drivers.`,
        refId: ticket._id,
        link: `/support/${ticket._id}`,
    });
    const support = await getSupportSettings();
    return res.status(201).json(new apiResponse(201, { ticketId: ticket._id, emergencyPhone: support.monthlyEmergencyPhone || null },
        'Support has your request. They will call you and arrange a cover driver.'));
});

export { reportRiderNoShow, sendEmergency, markRideStop };
export { getSubscriptionSettings, updateSubscriptionSettings, getSubscriptionRuns, reportDayOff, cancelDayOff };
