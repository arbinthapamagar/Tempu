// When a monthly-plan driver is off for a day, hand each of their plans to the
// first free backup and tell everyone. If no backup is free, admins are told
// so they can find someone, and the parent sees "finding a replacement".
import { Subscription } from '../models/subscription.model.js';
import { Driver } from '../models/driver.model.js';
import { Notification } from '../models/notification.model.js';
import { AdminNotification } from '../models/adminNotification.model.js';
import { Admin } from '../models/admin.model.js';
import { DriverAvailability } from '../models/driverAvaibility.mdoel.js';
import { pickCover, runsOn, addHistory, clashWith } from './subscriptionMatch.js';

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
    }).select('primaryDriver dayCovers days pickupTime dropoffTime').lean();
    return plans.filter((p) => runsOn(p, date)).map((p) => {
        const c = (p.dayCovers || []).find((x) => x.date === date);
        // Who actually drives it that day.
        const drives = c ? (c.coverDriver ? String(c.coverDriver) : null) : String(p.primaryDriver);
        return { ...p, driverIds: drives && ids.includes(drives) ? [drives] : [] };
    });
}

export async function coverDay(driver, date, reason = 'sick') {
    const off = await offDriverIds(date);
    const plans = await plansNeeding(driver, date);
    const driverUser = await Driver.findById(driver._id).populate('userId', 'name');
    const name = driverUser?.userId?.name || 'Your driver';
    const covered = [];
    const uncovered = [];

    for (const plan of plans) {
        if (!runsOn(plan, date)) continue;
        const existing = plan.dayCovers.find((c) => c.date === date);
        // Candidates: the backups, plus the main driver when it's a cover who dropped out.
        const pool = [...(plan.backupDrivers || [])];
        if (existing && plan.primaryDriver && String(plan.primaryDriver._id) !== String(driver._id)) pool.unshift(plan.primaryDriver);
        // Skip anyone already driving another plan at about the same time.
        const candidates = pool.filter((d) => String(d._id) !== String(driver._id));
        const busy = await ridesOn(candidates.map((d) => d._id), date, plan._id);
        const free = candidates.filter((d) => !clashWith(plan, busy.filter((b) => b.driverIds.includes(String(d._id)))));
        const cover = pickCover(free, off);

        const entry = {
            date,
            offDriver: existing?.offDriver || driver._id,
            coverDriver: cover?._id || null,
            reason: existing?.reason || reason,
        };
        plan.dayCovers = [...plan.dayCovers.filter((c) => c.date !== date), entry];
        const who = plan.riderName || plan.childName || 'the rider';
        addHistory(plan, {
            action: `${date}: ${name} ${REASON_TEXT[reason] || 'is off'}. ${cover ? `${cover.userId?.name || 'A backup'} covers` : 'No backup free, admins told'}`,
            by: 'driver', byName: name,
        });
        await plan.save();

        if (cover) {
            covered.push({ subscriptionId: plan._id, riderName: who, coverDriverId: cover._id, coverDriverName: cover.userId?.name || null });
            await notifyDriver(cover._id, 'You are covering a monthly ride',
                `${date}: please take ${who} (${plan.pickup.address} to ${plan.dropoff.address}) at ${plan.pickupTime || 'the usual time'}. The usual driver ${REASON_TEXT[reason] || 'is off'}.`, plan._id);
            await notifyParent(plan, 'Another driver today',
                `${name} ${REASON_TEXT[reason] || 'is off'} on ${date}. A backup driver will take ${who} instead.`);
        } else {
            uncovered.push({ subscriptionId: plan._id, riderName: who });
            await notifyParent(plan, 'Finding a replacement driver',
                `${name} ${REASON_TEXT[reason] || 'is off'} on ${date}. We are finding another driver for ${who} and will tell you soon.`);
            await notifyAdmins({
                title: 'Monthly ride needs a driver',
                body: `${date}: ${who} (${plan.pickup.address} to ${plan.dropoff.address}, ${plan.pickupTime || 'no time set'}) has no free backup. ${name} ${REASON_TEXT[reason] || 'is off'}.`,
                refId: plan._id,
            });
        }
    }
    return { covered, uncovered };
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
