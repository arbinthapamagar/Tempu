// Admin side of monthly plans: suggested drivers for a plan, assigning the
// main driver and backups, and covering a day by hand when no backup is free.
import { Subscription } from '../models/subscription.model.js';
import { Driver } from '../models/driver.model.js';
import { apiError } from '../utils/apiError.js';
import { apiResponse } from '../utils/apiResponse.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { scoreDriver, isDateString, nepalDate, PLAN_VEHICLE, addHistory, clashWith, runsOn } from '../utils/subscriptionMatch.js';
import { notifyDriver, notifyParent } from '../utils/subscriptionCover.js';

function guard(req) {
    if (!req.admin?.permissions?.manageSubscriptions) throw new apiError(403, 'Insufficient permissions');
}

// Signed-up Tempu drivers ranked for this plan: their route fits, they're
// free at its times, and they have room. Best first.
const getSubscriptionDriverMatches = asyncHandler(async (req, res) => {
    guard(req);
    const plan = await Subscription.findById(req.params.id);
    if (!plan) throw new apiError(404, 'Subscription not found');

    const drivers = await Driver.find({ 'subscriptionWork.enabled': true, status: 'approved', vehicleType: PLAN_VEHICLE })
        .populate('userId', 'name phone avatarUrl');
    const loads = await Subscription.aggregate([
        { $match: { status: { $in: ['active', 'paused'] }, primaryDriver: { $in: drivers.map((d) => d._id) }, _id: { $ne: plan._id } } },
        { $group: { _id: '$primaryDriver', n: { $sum: 1 } } },
    ]);
    const loadOf = Object.fromEntries(loads.map((l) => [String(l._id), l.n]));
    // Plans each driver already drives, to spot two rides at the same time.
    const busy = await Subscription.find({ status: { $in: ['active', 'paused'] }, primaryDriver: { $in: drivers.map((d) => d._id) }, _id: { $ne: plan._id } })
        .select('primaryDriver days pickupTime dropoffTime pickup.address dropoff.address').lean();
    const busyOf = (id) => busy.filter((b) => String(b.primaryDriver) === String(id));

    const matches = drivers
        .map((d) => {
            const s = scoreDriver(d, plan, loadOf[String(d._id)] || 0);
            if (!s) return null;
            const c = clashWith(plan, busyOf(d._id));
            return {
                driverId: d._id,
                name: d.userId?.name,
                phone: d.userId?.phone,
                avatarUrl: d.userId?.avatarUrl,
                vehiclePlate: d.vehiclePlate,
                vehicleModel: d.vehicleModel,
                rating: d.rating,
                totalRides: d.totalRides,
                ...s,
                isMain: String(plan.primaryDriver) === String(d._id),
                isBackup: (plan.backupDrivers || []).some((b) => String(b) === String(d._id)),
                // Already drives another plan at about the same time.
                clash: c ? `Already drives ${c.pickupTime}${c.dropoffTime ? `/${c.dropoffTime}` : ''}: ${c.pickup?.address} to ${c.dropoff?.address}` : null,
            };
        })
        .filter(Boolean)
        .sort((a, b) => (!!a.clash - !!b.clash) || a.score - b.score)
        .slice(0, 15);

    return res.status(200).json(new apiResponse(200, {
        signedUp: drivers.length,
        matches,
    }, 'Driver matches'));
});

// Body: { driverId, backupDriverIds?: [] } - main driver plus backups in order.
const assignDriverToSubscription = asyncHandler(async (req, res) => {
    guard(req);
    const { driverId, backupDriverIds = [] } = req.body || {};
    const ids = [driverId, ...backupDriverIds].filter(Boolean).map(String);
    if (!driverId) throw new apiError(400, 'driverId is required');
    if (new Set(ids).size !== ids.length) throw new apiError(400, 'A driver can only be listed once');
    if (backupDriverIds.length > 3) throw new apiError(400, 'Up to 3 backup drivers');

    const drivers = await Driver.find({ _id: { $in: ids } });
    for (const id of ids) {
        const d = drivers.find((x) => String(x._id) === id);
        if (!d) throw new apiError(404, 'Driver not found');
        if (d.status !== 'approved') throw new apiError(400, 'Every driver must be approved');
    }

    const plan = await Subscription.findById(req.params.id).populate('userId', 'name phone');
    if (!plan) throw new apiError(404, 'Subscription not found');
    if (plan.vehicleType === PLAN_VEHICLE && drivers.some((d) => d.vehicleType !== PLAN_VEHICLE)) {
        throw new apiError(400, 'This is a Tempu plan: pick Tempu drivers');
    }

    const before = String(plan.primaryDriver || '');
    if (before && before !== String(driverId)) {
        // Day-off covers made for the old main driver no longer apply: from
        // today on, the new main driver drives those days.
        const today = nepalDate();
        plan.dayCovers = plan.dayCovers.filter((c) => c.date < today || String(c.offDriver) !== before);
    }
    plan.primaryDriver = driverId;
    plan.backupDrivers = backupDriverIds;
    plan.assignedAt = new Date();
    const nameOf = async (id) => (await Driver.findById(id).populate('userId', 'name'))?.userId?.name || 'driver';
    const mainName = await nameOf(driverId);
    const backupNames = await Promise.all(backupDriverIds.map(nameOf));
    addHistory(plan, {
        action: `Main driver ${mainName}${backupNames.length ? `, backups ${backupNames.join(', ')}` : ', no backups'}`,
        by: 'admin', byName: req.admin.name,
    });
    await plan.save();

    const route = `${plan.pickup.address} to ${plan.dropoff.address}`;
    const times = `${plan.pickupTime || ''}${plan.dropoffTime ? ` and back ${plan.dropoffTime}` : ''}`;
    if (before !== String(driverId)) {
        await notifyDriver(driverId, 'New monthly ride', `You are the main driver for ${plan.riderName || plan.userId?.name || 'a rider'}: ${route}, ${times}.`, plan._id);
        await notifyParent(plan, 'Your driver is assigned', `A Tempu driver is assigned to your monthly plan (${route}). See the driver in Subscriptions.`);
    }
    for (const b of backupDriverIds) {
        await notifyDriver(b, 'Backup for a monthly ride', `You are a backup driver for ${route}, ${times}. You'll be asked only if the main driver is off.`, plan._id);
    }

    const out = await Subscription.findById(plan._id)
        .populate('userId', 'name phone')
        .populate({ path: 'primaryDriver', populate: { path: 'userId', select: 'name phone' } })
        .populate({ path: 'backupDrivers', populate: { path: 'userId', select: 'name phone' } });
    return res.status(200).json(new apiResponse(200, out, 'Drivers assigned'));
});

// Admin sets who covers one day (when no backup was free). Body: { date, driverId }.
const setSubscriptionDayCover = asyncHandler(async (req, res) => {
    guard(req);
    const { date, driverId } = req.body || {};
    if (!isDateString(date)) throw new apiError(400, 'date must be YYYY-MM-DD');
    if (date < nepalDate()) throw new apiError(400, 'That day has passed');
    const driver = await Driver.findById(driverId);
    if (!driver || driver.status !== 'approved') throw new apiError(400, 'Pick an approved driver');

    const plan = await Subscription.findById(req.params.id);
    if (!plan) throw new apiError(404, 'Subscription not found');
    const existing = plan.dayCovers.find((c) => c.date === date);
    const offDriver = existing?.offDriver || plan.primaryDriver;
    if (!offDriver) throw new apiError(400, 'Assign a main driver to this plan first');
    if (String(offDriver) === String(driver._id)) throw new apiError(400, 'Pick a driver other than the one who is off');
    // Warn (don't block) when this driver already has a ride at that time.
    const theirs = await Subscription.find({ status: 'active', _id: { $ne: plan._id }, primaryDriver: driver._id }).select('days pickupTime dropoffTime pickup.address dropoff.address').lean();
    const clash = clashWith(plan, theirs.filter((t) => runsOn(t, date)));
    const coverName = (await Driver.findById(driver._id).populate('userId', 'name'))?.userId?.name || 'driver';
    addHistory(plan, { action: `${date}: ${coverName} covers (picked by admin)`, by: 'admin', byName: req.admin.name });
    plan.dayCovers = [
        ...plan.dayCovers.filter((c) => c.date !== date),
        { date, offDriver, coverDriver: driver._id, reason: existing?.reason || 'other' },
    ];
    await plan.save();
    await notifyDriver(driver._id, 'You are covering a monthly ride', `${date}: ${plan.pickup.address} to ${plan.dropoff.address} at ${plan.pickupTime || 'the usual time'}.`, plan._id);
    await notifyParent(plan, 'Driver found', `Another Tempu driver will drive on ${date}.`);
    const msg = clash ? `Day covered. Note: ${coverName} also drives at ${clash.pickupTime} that day.` : 'Day covered';
    return res.status(200).json(new apiResponse(200, plan, msg));
});

export { getSubscriptionDriverMatches, assignDriverToSubscription, setSubscriptionDayCover };
