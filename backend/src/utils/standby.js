// Daily standby drivers for monthly plans. Each area with monthly rides gets
// standby drivers for the day (1 per `perDrivers` monthly drivers there),
// chosen fairly: whoever was on standby least recently goes first. A standby
// driver takes no monthly riders that day and covers absent drivers nearby.
import { Subscription } from '../models/subscription.model.js';
import { Driver } from '../models/driver.model.js';
import { Pricing } from '../models/pricing.model.js';
import { StandbyDuty } from '../models/standbyDuty.model.js';
import { Transaction } from '../models/transaction.model.js';
import { DriverAvailability } from '../models/driverAvaibility.mdoel.js';
import { metresBetween } from '../config/dispatch.js';
import { runsOn, skippedLegs, legsOf, isSuspended, PLAN_VEHICLE, nepalDate, nepalNow } from './subscriptionMatch.js';

export const STANDBY_DEFAULTS = { enabled: true, perDrivers: 8, fee: 75, areaKm: 3, strikeLimit: 3, suspendDays: 30 };
export const ROSTER_HOUR = 20; // tomorrow's roster is made at 8 pm Nepal time
const LAT_KM = 111;
const LNG_KM = 111 * Math.cos((27.7 * Math.PI) / 180); // Kathmandu valley

export async function standbySettings() {
    const p = await Pricing.findOne({ key: 'global' }).select('subscriptionStandby').lean();
    return { ...STANDBY_DEFAULTS, ...(p?.subscriptionStandby || {}) };
}

// The area square a point falls in: { key, center: [lng, lat] }.
export function areaOf([lng, lat], km = 3) {
    const dLat = km / LAT_KM;
    const dLng = km / LNG_KM;
    const i = Math.floor(lat / dLat);
    const j = Math.floor(lng / dLng);
    return { key: `${km}:${i}:${j}`, center: [(j + 0.5) * dLng, (i + 0.5) * dLat] };
}

// How many standby drivers each area needs. `rides`: [{ areaKey, driverId }].
export function standbyNeed(rides, perDrivers = 8) {
    const byArea = {};
    for (const r of rides) {
        if (!r.driverId) continue;
        (byArea[r.areaKey] ||= new Set()).add(String(r.driverId));
    }
    return Object.fromEntries(Object.entries(byArea).map(([k, set]) => [k, { drivers: set.size, need: Math.max(1, Math.ceil(set.size / Math.max(1, perDrivers))) }]));
}

// Fair order: never on standby first, then least recent, then nearest.
export function rankStandby(candidates) {
    const t = (c) => (c.lastStandbyAt ? new Date(c.lastStandbyAt).getTime() : 0);
    return [...candidates].sort((a, b) => t(a) - t(b) || a.km - b.km);
}

// Km from a driver's preferred routes (or last location) to a point.
export function driverKmTo(driver, point) {
    const pts = [];
    for (const r of driver.subscriptionWork?.routes || []) {
        if (r.from?.location?.coordinates?.length === 2) pts.push(r.from.location.coordinates);
        if (r.to?.location?.coordinates?.length === 2) pts.push(r.to.location.coordinates);
    }
    const loc = driver.currentLocation?.coordinates;
    if (loc && (loc[0] || loc[1])) pts.push(loc);
    if (!pts.length) return null;
    return Math.min(...pts.map((p) => metresBetween(p, point) / 1000));
}

// Who drives a plan on a date: the day's cover (may be null) or the main driver.
export function drivesOn(plan, date) {
    const c = (plan.dayCovers || []).find((x) => x.date === date);
    const d = c ? c.coverDriver : plan.primaryDriver;
    return d ? String(d._id || d) : null;
}

async function plansOn(date) {
    const plans = await Subscription.find({
        status: 'active',
        startDate: { $lte: new Date(`${date}T23:59:59Z`) },
        endDate: { $gte: new Date(`${date}T00:00:00Z`) },
    }).select('pickup dropoff days pickupTime dropoffTime primaryDriver dayCovers skips').lean();
    return plans.filter((p) => runsOn(p, date) && skippedLegs(p, date).length < legsOf(p).length);
}

async function offIds(date) {
    return (await DriverAvailability.find({ date: new Date(`${date}T00:00:00Z`), isAvailable: false }).distinct('driverId')).map(String);
}

function areaName(addresses) {
    const counts = {};
    for (const a of addresses) {
        const n = String(a || '').split(',')[0].trim();
        if (n) counts[n] = (counts[n] || 0) + 1;
    }
    return Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0] || 'Area';
}

// Makes (or tops up) the standby roster for a date. Safe to run again: it
// only fills slots that are missing. `notify(driverId, title, body)` is
// optional. Returns the roster.
export async function buildRoster(date, { notify } = {}) {
    const cfg = await standbySettings();
    if (!cfg.enabled) return rosterFor(date);
    const plans = await plansOn(date);
    const rides = plans.map((p) => {
        const a = areaOf(p.pickup.location.coordinates, cfg.areaKm);
        return { areaKey: a.key, center: a.center, driverId: drivesOn(p, date), address: p.pickup.address };
    });
    const need = standbyNeed(rides, cfg.perDrivers);
    const existing = await StandbyDuty.find({ date, status: { $ne: 'released' } }).lean();
    const released = await StandbyDuty.find({ date, status: 'released' }).distinct('driverId');
    const busy = new Set([
        ...rides.map((r) => r.driverId).filter(Boolean),
        ...existing.map((d) => String(d.driverId)),
        ...released.map(String),
        ...(await offIds(date)),
    ]);
    const pool = await Driver.find({ 'subscriptionWork.enabled': true, status: 'approved', vehicleType: PLAN_VEHICLE })
        .populate('userId', 'name').lean();

    // Busiest areas pick first.
    const areas = Object.entries(need).sort((a, b) => b[1].drivers - a[1].drivers);
    for (const [key, n] of areas) {
        const have = existing.filter((d) => d.areaKey === key).length;
        let missing = n.need - have;
        if (missing <= 0) continue;
        const inArea = rides.filter((r) => r.areaKey === key);
        const center = inArea[0].center;
        const name = areaName(inArea.map((r) => r.address));
        const ranked = rankStandby(pool
            .filter((d) => !busy.has(String(d._id)) && !isSuspended(d))
            .map((d) => ({ d, km: driverKmTo(d, center), lastStandbyAt: d.subscriptionWork?.lastStandbyAt }))
            .filter((c) => c.km != null && c.km <= cfg.areaKm * 2));
        for (const c of ranked) {
            if (missing <= 0) break;
            await StandbyDuty.create({ date, areaKey: key, areaName: name, center: { type: 'Point', coordinates: center }, driverId: c.d._id });
            await Driver.updateOne({ _id: c.d._id }, { $set: { 'subscriptionWork.lastStandbyAt': new Date() } });
            busy.add(String(c.d._id));
            missing -= 1;
            if (notify) {
                await notify(c.d._id, 'You are on standby',
                    `${date}: standby for monthly rides in the ${name} area. Stay nearby; if a monthly driver is off you'll get their ride. Rs ${cfg.fee} for the day.`);
            }
        }
    }
    return rosterFor(date);
}

// The roster for a date, grouped by area, for the admin.
export async function rosterFor(date) {
    const cfg = await standbySettings();
    const plans = await plansOn(date);
    const rides = plans.map((p) => ({ areaKey: areaOf(p.pickup.location.coordinates, cfg.areaKm).key, driverId: drivesOn(p, date), address: p.pickup.address }));
    const need = standbyNeed(rides, cfg.perDrivers);
    const duties = await StandbyDuty.find({ date })
        .populate({ path: 'driverId', select: 'vehiclePlate userId', populate: { path: 'userId', select: 'name phone' } })
        .populate({ path: 'coverFor', select: 'riderName childName' })
        .sort({ createdAt: 1 }).lean();
    const keys = new Set([...Object.keys(need), ...duties.map((d) => d.areaKey)]);
    const areas = [...keys].map((key) => {
        const ds = duties.filter((d) => d.areaKey === key);
        return {
            areaKey: key,
            areaName: ds[0]?.areaName || areaName(rides.filter((r) => r.areaKey === key).map((r) => r.address)),
            monthlyDrivers: need[key]?.drivers || 0,
            need: need[key]?.need || 0,
            duties: ds.map((d) => ({
                _id: d._id,
                status: d.status,
                feePaid: d.feePaid,
                fee: d.fee,
                driver: { _id: d.driverId?._id, name: d.driverId?.userId?.name, phone: d.driverId?.userId?.phone, vehiclePlate: d.driverId?.vehiclePlate },
                coverFor: (d.coverFor || []).map((s) => ({ _id: s._id, riderName: s.riderName || s.childName })),
            })),
        };
    }).sort((a, b) => b.monthlyDrivers - a.monthlyDrivers);
    return { date, settings: cfg, areas };
}

// Standby drivers on duty on `date` within reach of a point, nearest first.
export async function standbyNear(date, point) {
    const cfg = await standbySettings();
    if (!cfg.enabled) return [];
    const duties = await StandbyDuty.find({ date, status: { $ne: 'released' } }).lean();
    return duties
        .map((d) => ({ duty: d, km: metresBetween(d.center.coordinates, point) / 1000 }))
        .filter((x) => x.km <= cfg.areaKm * 2)
        .sort((a, b) => a.km - b.km);
}

// A standby driver can't do the day (off, or replaced by an admin): release
// them and put the next driver in the rotation on.
export async function releaseStandby(driverId, date, opts) {
    const duty = await StandbyDuty.findOneAndUpdate({ date, driverId, status: { $ne: 'released' } }, { status: 'released' }, { new: true });
    if (!duty) return null;
    if (date >= nepalDate()) await buildRoster(date, opts);
    return duty;
}

// Pays the standby fee for days that have ended (not for released duties).
export async function payStandby(today = nepalDate()) {
    const cfg = await standbySettings();
    const due = await StandbyDuty.find({ date: { $lt: today }, status: { $ne: 'released' }, feePaid: false });
    let paid = 0;
    for (const d of due) {
        // Claim it first so two runs can't pay twice.
        const claimed = await StandbyDuty.findOneAndUpdate({ _id: d._id, feePaid: false }, { feePaid: true, fee: cfg.fee }, { new: true });
        if (!claimed || !(cfg.fee > 0)) continue;
        await Driver.updateOne({ _id: d.driverId }, { $inc: { walletBalance: cfg.fee, earnings: cfg.fee } });
        await Transaction.create({ driverId: d.driverId, amount: cfg.fee, type: 'admin_credit', method: 'wallet', status: 'completed', note: `Monthly standby ${d.date} (${d.areaName} area)` });
        paid += 1;
    }
    return paid;
}

// Runs every few minutes: from 8 pm make tomorrow's roster, keep today's
// filled, and pay finished days. `onTomorrow(date)` lets the caller retry
// covers that are still missing once the roster exists.
export async function runStandbyJobs({ notify, onTomorrow } = {}) {
    const now = nepalNow();
    await payStandby(now.date);
    await buildRoster(now.date, { notify });
    if (now.minutes >= ROSTER_HOUR * 60) {
        const tomorrow = nepalDate(new Date(Date.now() + 864e5));
        await buildRoster(tomorrow, { notify });
        if (onTomorrow) await onTomorrow(tomorrow);
    }
}
