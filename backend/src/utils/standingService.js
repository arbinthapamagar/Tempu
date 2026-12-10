// DB side of levels, cancellation blocks and demand zones.
import { Trip } from '../models/trip.model.js';
import { Driver } from '../models/driver.model.js';
import { levelFor } from './levels.js';
import { cancelStanding, CANCEL_POLICY } from './cancelPolicy.js';
import { demandZones, surgeAt } from './demand.js';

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

export async function currentDemand() {
    const [trips, drivers] = await Promise.all([
        Trip.find({ status: 'pending', createdAt: { $gte: since(REQUEST_AGE_MS) } })
            .select('pickup.location.coordinates').lean(),
        Driver.find({ isOnline: true, isOnRide: { $ne: true }, lastActiveAt: { $gte: since(DRIVER_AGE_MS) } })
            .select('currentLocation.coordinates').lean(),
    ]);
    const pt = (c) => (Array.isArray(c) && c.length === 2 ? { lng: Number(c[0]), lat: Number(c[1]) } : null);
    return demandZones(
        trips.map((t) => pt(t.pickup?.location?.coordinates)).filter(Boolean),
        drivers.map((d) => pt(d.currentLocation?.coordinates)).filter((p) => p && (p.lat || p.lng)),
    );
}

export async function surgeForPickup(point) {
    return surgeAt(await currentDemand(), point);
}
