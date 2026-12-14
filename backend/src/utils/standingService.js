// DB side of levels, cancellation blocks and demand zones.
import { Trip } from '../models/trip.model.js';
import { Driver } from '../models/driver.model.js';
import { levelFor } from './levels.js';
import { cancelStanding, CANCEL_POLICY } from './cancelPolicy.js';
import { Pricing } from '../models/pricing.model.js';
import { demandZones, surgeAt } from './demand.js';
import { demandOf } from './fareCalc.js';

const since = (ms) => new Date(Date.now() - ms);

// A customer's cancellation only counts once a driver had accepted.
export async function customerCancelStanding(userId) {
    const rows = await Trip.find({
        userId, status: 'cancelled', cancelledBy: 'rider', driverId: { $ne: null },
        cancelledAt: { $gte: since(CANCEL_POLICY.windowMs) },
    }).select('cancelledAt').lean();
    return cancelStanding(rows.map((r) => r.cancelledAt));
}

export async function driverCancelStanding(driverId) {
    const rows = await Trip.find({
        driverId, status: 'cancelled', cancelledBy: 'driver',
        cancelledAt: { $gte: since(CANCEL_POLICY.windowMs) },
    }).select('cancelledAt').lean();
    return cancelStanding(rows.map((r) => r.cancelledAt));
}

export async function customerLevel(userId) {
    return levelFor(await Trip.countDocuments({ userId, status: 'completed' }));
}

// Requests still waiting (last 20 min) vs free online drivers (seen in 10 min).
const REQUEST_AGE_MS = 20 * 60 * 1000;
const DRIVER_AGE_MS = 10 * 60 * 1000;

// Tier settings from Pricing (defaults when not set yet).
export async function demandSettings() {
    const pricing = await Pricing.findOne({ key: 'global' }).select('demand').lean();
    return demandOf(pricing);
}

export async function currentDemand() {
    const [trips, drivers, tiers] = await Promise.all([
        Trip.find({ status: 'pending', createdAt: { $gte: since(REQUEST_AGE_MS) } })
            .select('pickup.location.coordinates').lean(),
        Driver.find({ isOnline: true, isOnRide: { $ne: true }, lastActiveAt: { $gte: since(DRIVER_AGE_MS) } })
            .select('currentLocation.coordinates').lean(),
        demandSettings(),
    ]);
    const pt = (c) => (Array.isArray(c) && c.length === 2 ? { lng: Number(c[0]), lat: Number(c[1]) } : null);
    return demandZones(
        trips.map((t) => pt(t.pickup?.location?.coordinates)).filter(Boolean),
        drivers.map((d) => pt(d.currentLocation?.coordinates)).filter((p) => p && (p.lat || p.lng)),
        tiers,
    );
}

export async function surgeForPickup(point) {
    return surgeAt(await currentDemand(), point);
}

// Multiplier and tier ('normal' | 'busy' | 'massive') at a pickup point.
export async function demandAtPickup(point) {
    const zones = await currentDemand();
    const zone = zones.find((z) => surgeAt([z], point) > 1);
    return { multiplier: zone?.multiplier || 1, tier: zone?.tier || 'normal' };
}
