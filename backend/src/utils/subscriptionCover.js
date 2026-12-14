// When a monthly-plan driver is off for a day, hand each of their plans to the
// first free backup and tell everyone. If no backup is free, admins are told
// so they can find someone, and the parent sees "finding a replacement".
import { Subscription } from '../models/subscription.model.js';
import { Driver } from '../models/driver.model.js';
import { Notification } from '../models/notification.model.js';
import { AdminNotification } from '../models/adminNotification.model.js';
import { Admin } from '../models/admin.model.js';
import { DriverAvailability } from '../models/driverAvaibility.mdoel.js';
import { pickCover, runsOn, addHistory, clashWith, scoreDriver, isSuspended, PLAN_VEHICLE } from './subscriptionMatch.js';
import { standbyNear, releaseStandby } from './standby.js';
import { StandbyDuty } from '../models/standbyDuty.model.js';

const REASON_TEXT = { sick: 'is sick', personal: 'is away', vehicle_issue: 'has a vehicle problem', other: 'is not available' };

function quiet(p, what) {
    return Promise.resolve(p).catch((e) => console.error(`[subscriptionCover] ${what}:`, e.message));
}

export async function notifyAdmins({ title, body, refId, link = '/subscriptions' }) {
    const admins = await Admin.find({ isActive: true, 'permissions.manageSubscriptions': true }).select('_id');
    await Promise.all(admins.map((a) => quiet(AdminNotification.create({
        adminId: a._id, title, body, type: 'subscription', link, refId,
    }), 'admin notify')));
}

export function notifyParent(plan, title, body) {
    return quiet(Notification.create({ userId: plan.userId?._id || plan.userId, title, body, type: 'subscription_alert', refId: plan._id }), 'parent notify');
}

export function notifyDriver(driverId, title, body, refId) {
    return quiet(Notification.create({ driverId, title, body, type: 'subscription_alert', refId }), 'driver notify');
}

async function offDriverIds(date) {
    return DriverAvailability.find({ date: new Date(`${date}T00:00:00Z`), isAvailable: false }).distinct('driverId');
}

// Plans that need this driver on `date`: their own ones, plus any they were
// covering for someone else.
async function plansNeeding(driver, date) {
    return Subscription.find({
        status: 'active',
        startDate: { $lte: new Date(`${date}T23:59:59Z`) },
        endDate: { $gte: new Date(`${date}T00:00:00Z`) },
        $or: [
            { primaryDriver: driver._id },
            { dayCovers: { $elemMatch: { date, coverDriver: driver._id } } },
        ],
    }).populate({ path: 'backupDrivers', select: 'status userId', populate: { path: 'userId', select: 'name' } })
        .populate({ path: 'primaryDriver', select: 'status userId', populate: { path: 'userId', select: 'name' } });
}

// Plans the given drivers drive on `date` (as main, or covering), with who
// drives each: [{ ...plan, driverIds: [..] }]. Excludes `exceptId`.
async function ridesOn(driverIds, date, exceptId) {
    if (!driverIds.length) return [];
    const ids = driverIds.map(String);
    const plans = await Subscription.find({
        _id: { $ne: exceptId },
        status: 'active',
        $or: [{ primaryDriver: { $in: driverIds } }, { dayCovers: { $elemMatch: { date, coverDriver: { $in: driverIds } } } }],
    }).select('primaryDriver dayCovers days pickupTime dropoffTime pickup dropoff').lean();
    return plans.filter((p) => runsOn(p, date)).map((p) => {
        const c = (p.dayCovers || []).find((x) => x.date === date);
        // Who actually drives it that day.
        const drives = c ? (c.coverDriver ? String(c.coverDriver) : null) : String(p.primaryDriver);
        return { ...p, driverIds: drives && ids.includes(drives) ? [drives] : [] };
    });
}

// Finds a cover for one plan on a date, in order: the plan's own backups (or
// the main driver when a cover dropped out), the day's standby driver near the
// pickup, then any other free monthly driver whose route fits. Skips anyone
// off that day or already driving at about the same time.
// Returns { driver, source, duty } or null.
async function findCover(plan, date, offDriverId) {
    const off = new Set((await offDriverIds(date)).map(String));
    if (offDriverId) off.add(String(offDriverId));
    const freeOf = async (drivers) => {
        const list = drivers.filter((d) => d && !off.has(String(d._id)) && !isSuspended(d));
        if (!list.length) return [];
        const busy = await ridesOn(list.map((d) => d._id), date, plan._id);
        return list.filter((d) => !clashWith(plan, busy.filter((x) => x.driverIds.includes(String(d._id))), { capacity: d.vehicleCapacity || 4 }));
    };

    // 1. The plan's own backups.
    const existing = plan.dayCovers.find((c) => c.date === date);
    const pool = [...(plan.backupDrivers || [])];
    if (existing && plan.primaryDriver && String(plan.primaryDriver._id) !== String(offDriverId)) pool.unshift(plan.primaryDriver);
    const backup = pickCover(await freeOf(pool), [...off]);
    if (backup) return { driver: backup, source: 'backup' };

    // 2. Standby on duty near the pickup.
    const near = await standbyNear(date, plan.pickup.location.coordinates);
    if (near.length) {
        const drivers = await Driver.find({ _id: { $in: near.map((n) => n.duty.driverId) } }).populate('userId', 'name');
        const free = await freeOf(drivers);
        for (const n of near) {
            const d = free.find((x) => String(x._id) === String(n.duty.driverId));
            if (d) return { driver: d, source: 'standby', duty: n.duty };
        }
    }

    // 3. Any other free monthly driver whose route and hours fit.
    const others = await Driver.find({ 'subscriptionWork.enabled': true, status: 'approved', vehicleType: PLAN_VEHICLE })
        .populate('userId', 'name');
    const fits = others
        .map((d) => ({ d, s: scoreDriver(d, plan, 0) }))
        .filter((x) => x.s)
        .sort((a, b) => a.s.score - b.s.score)
        .map((x) => x.d);
    const other = (await freeOf(fits))[0];
    if (other) return { driver: other, source: 'other' };
    return null;
}

const SOURCE_TEXT = { backup: 'a backup driver', standby: 'the standby driver', other: 'another Tempu driver', admin: 'a driver picked by Tempu' };

async function useCover(plan, date, cover) {
    if (cover?.source === 'standby' && cover.duty) {
        await StandbyDuty.updateOne({ _id: cover.duty._id }, { $set: { status: 'covering' }, $addToSet: { coverFor: plan._id } });
    }
}

export async function coverDay(driver, date, reason = 'sick', { shortNotice = false } = {}) {
    const plans = await plansNeeding(driver, date);
    const driverUser = await Driver.findById(driver._id).populate('userId', 'name');
    const name = driverUser?.userId?.name || 'Your driver';
    const covered = [];
    const uncovered = [];

    for (const plan of plans) {
        if (!runsOn(plan, date)) continue;
        const existing = plan.dayCovers.find((c) => c.date === date);
        const cover = await findCover(plan, date, driver._id);
        const entry = {
            date,
            offDriver: existing?.offDriver || driver._id,
            coverDriver: cover?.driver?._id || null,
            reason: existing?.reason || reason,
            source: cover?.source || null,
            shortNotice,
        };
        plan.dayCovers = [...plan.dayCovers.filter((c) => c.date !== date), entry];
        const who = plan.riderName || plan.childName || 'the rider';
        const coverName = cover?.driver?.userId?.name || 'A driver';
        addHistory(plan, {
            action: `${date}: ${name} ${REASON_TEXT[reason] || 'is off'}${shortNotice ? ' (short notice)' : ''}. ${cover ? `${coverName} covers (${cover.source})` : 'No driver free, admins told'}`,
            by: 'driver', byName: name,
        });
        await plan.save();
        await useCover(plan, date, cover);

        if (cover) {
            covered.push({ subscriptionId: plan._id, riderName: who, coverDriverId: cover.driver._id, coverDriverName: cover.driver.userId?.name || null, source: cover.source });
            await notifyDriver(cover.driver._id, 'You are covering a monthly ride',
                `${date}: please take ${who} (${plan.pickup.address} to ${plan.dropoff.address}) at ${plan.pickupTime || 'the usual time'}. The usual driver ${REASON_TEXT[reason] || 'is off'}.`, plan._id);
            await notifyParent(plan, 'Another driver that day',
                `${name} ${REASON_TEXT[reason] || 'is off'} on ${date}. ${coverName}, ${SOURCE_TEXT[cover.source]}, will take ${who} instead.`);
        } else {
            uncovered.push({ subscriptionId: plan._id, riderName: who });
            await notifyParent(plan, 'Finding a replacement driver',
                `${name} ${REASON_TEXT[reason] || 'is off'} on ${date}. We are finding another driver for ${who} and will tell you soon.`);
            await notifyAdmins({
                title: 'Monthly ride needs a driver',
                body: `${date}: ${who} (${plan.pickup.address} to ${plan.dropoff.address}, ${plan.pickupTime || 'no time set'}) has no free driver. ${name} ${REASON_TEXT[reason] || 'is off'}.`,
                refId: plan._id,
            });
        }
    }
    return { covered, uncovered };
}

// Once tomorrow's standby roster exists, try again for days still without a
// cover (leave taken days ahead, when no backup was free then).
export async function retryUncovered(date) {
    const plans = await Subscription.find({ status: 'active', dayCovers: { $elemMatch: { date, coverDriver: null } } })
        .populate({ path: 'backupDrivers', populate: { path: 'userId', select: 'name' } })
        .populate({ path: 'primaryDriver', populate: { path: 'userId', select: 'name' } });
    let filled = 0;
    for (const plan of plans) {
        const entry = plan.dayCovers.find((c) => c.date === date);
        // Emergency days are for an admin to fill.
        if (!entry || entry.shortNotice) continue;
        const cover = await findCover(plan, date, entry.offDriver);
        if (!cover) continue;
        entry.coverDriver = cover.driver._id;
        entry.source = cover.source;
        plan.markModified('dayCovers');
        addHistory(plan, { action: `${date}: ${cover.driver.userId?.name || 'A driver'} covers (${cover.source}, found overnight)` });
        await plan.save();
        await useCover(plan, date, cover);
        await notifyDriver(cover.driver._id, 'You are covering a monthly ride',
            `${date}: please take ${plan.riderName || plan.childName || 'the rider'} (${plan.pickup.address} to ${plan.dropoff.address}) at ${plan.pickupTime || 'the usual time'}.`, plan._id);
        await notifyParent(plan, 'Driver found', `${cover.driver.userId?.name || 'A driver'} will take the ride on ${date}.`);
        filled += 1;
    }
    return filled;
}

// Emergency leave arranged through support: mark the driver off and leave each
// of their plans waiting for an admin to pick the cover.
export async function markDriverOff(driverId, date, reason = 'sick', { adminName = null } = {}) {
    await DriverAvailability.findOneAndUpdate(
        { driverId, date: new Date(`${date}T00:00:00Z`) },
        { $set: { isAvailable: false, unavailableReason: reason } },
        { upsert: true, new: true },
    );
    await releaseStandby(driverId, date, { notify: (id, t, b) => notifyDriver(id, t, b) });
    const driver = await Driver.findById(driverId).populate('userId', 'name');
    const name = driver?.userId?.name || 'The driver';
    const plans = await plansNeeding({ _id: driverId }, date);
    const out = [];
    for (const plan of plans) {
        if (!runsOn(plan, date)) continue;
        const existing = plan.dayCovers.find((c) => c.date === date);
        if (existing?.coverDriver && String(existing.coverDriver) !== String(driverId)) continue;
        const row = { _id: plan._id, riderName: plan.riderName || plan.childName, pickupTime: plan.pickupTime, dropoffTime: plan.dropoffTime, pickup: { address: plan.pickup.address }, dropoff: { address: plan.dropoff.address } };
        // Already marked off by an admin (button pressed again): just list it.
        if (existing && existing.shortNotice && !existing.coverDriver && String(existing.offDriver) === String(driverId)) {
            out.push(row);
            continue;
        }
        plan.dayCovers = [...plan.dayCovers.filter((c) => c.date !== date), {
            date, offDriver: existing?.offDriver || driverId, coverDriver: null, reason, source: null, shortNotice: true,
        }];
        addHistory(plan, { action: `${date}: ${name} ${REASON_TEXT[reason] || 'is off'} (emergency, via support). Admin to pick a cover`, by: 'admin', byName: adminName });
        await plan.save();
        await notifyParent(plan, 'Finding a replacement driver',
            `${name} can't drive on ${date}. Tempu is arranging another driver for ${plan.riderName || plan.childName || 'your ride'} and will tell you soon.`);
        out.push(row);
    }
    return { date, driver: { _id: driverId, name }, plans: out };
}

// Driver is back for the day: drop the covers made for their own plans.
export async function uncoverDay(driver, date) {
    const plans = await Subscription.find({ primaryDriver: driver._id, dayCovers: { $elemMatch: { date, offDriver: driver._id } } });
    for (const plan of plans) {
        const c = plan.dayCovers.find((x) => x.date === date);
        plan.dayCovers = plan.dayCovers.filter((x) => x.date !== date);
        const back = (await Driver.findById(driver._id).populate('userId', 'name'))?.userId?.name || 'The driver';
        addHistory(plan, { action: `${date}: ${back} is back and drives`, by: 'driver', byName: back });
        await plan.save();
        if (c?.coverDriver) await notifyDriver(c.coverDriver, 'Cover no longer needed', `${date}: the usual driver is back for ${plan.riderName || plan.childName || 'the monthly ride'}. No need to cover.`, plan._id);
        await notifyParent(plan, 'Your usual driver is back', `Your usual driver will drive on ${date}.`);
    }
    return plans.length;
}
