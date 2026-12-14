// A driver's monthly rides for one day, grouped into shared trips: rides in
// the same direction within POOL.windowMin of each other go together, in the
// shortest pickup order (see poolRoute.js). Done stops are left out of the
// remaining route, so arrival times follow the driver's real progress.
import { POOL, planRoute } from './poolRoute.js';
import { legsOf, minutesOf, skippedLegs } from './subscriptionMatch.js';

const LEG_TIME = { go: 'pickupTime', return: 'dropoffTime' };

export function logOf(plan, date, leg) {
    return (plan.rideLog || []).find((l) => l.date === date && l.leg === leg) || null;
}

export function legState(plan, date, leg) {
    if (skippedLegs(plan, date).includes(leg)) return 'skipped';
    if ((plan.noShows || []).some((n) => n.date === date && n.leg === leg && n.who === 'rider')) return 'no_show';
    const log = logOf(plan, date, leg);
    if (log?.droppedAt) return 'dropped';
    if (log?.pickedAt) return 'picked';
    return 'waiting';
}

const riderName = (p) => p.riderName || p.childName || p.userId?.name || 'Rider';

// plans: the plans this driver drives on `date`. start: driver [lng,lat] or null.
export function buildTrips(plans, date, start = null) {
    const legs = [];
    for (const p of plans) {
        for (const leg of legsOf(p)) {
            const t = minutesOf(p[LEG_TIME[leg]]);
            if (t == null) continue;
            const state = legState(p, date, leg);
            if (state === 'skipped' || state === 'no_show') continue;
            const a = p.pickup.location.coordinates;
            const b = p.dropoff.location.coordinates;
            legs.push({ plan: p, leg, t, state, from: leg === 'go' ? a : b, to: leg === 'go' ? b : a,
                fromAddress: leg === 'go' ? p.pickup.address : p.dropoff.address,
                toAddress: leg === 'go' ? p.dropoff.address : p.pickup.address });
        }
    }
    legs.sort((x, y) => x.t - y.t);
    const groups = [];
    for (const l of legs) {
        const g = groups.find((x) => x.leg === l.leg && l.t - x.t <= POOL.windowMin);
        if (g) g.items.push(l); else groups.push({ leg: l.leg, t: l.t, items: [l] });
    }
    return groups.map((g) => tripOut(g, date, start));
}

function tripOut(g, date, start) {
    const byId = Object.fromEntries(g.items.map((l) => [String(l.plan._id), l]));
    // Whole planned route (for the list), and what is left (for arrival times).
    const all = planRoute(g.items.map((l) => ({ id: String(l.plan._id), pickup: l.from, dropoff: l.to })), null);
    const open = g.items.filter((l) => l.state !== 'dropped');
    const here = start || open[0]?.from || null;
    const left = planRoute(open.map((l) => ({ id: String(l.plan._id), pickup: l.state === 'picked' ? here : l.from, dropoff: l.to })), here);
    const leftStops = left.stops.filter((s) => !(s.type === 'pickup' && byId[s.id].state === 'picked'));
    const eta = Object.fromEntries(leftStops.map((s) => [`${s.type}:${s.id}`, s.etaMin]));
    const order = leftStops.map((s) => `${s.type}:${s.id}`);
    const hh = String(Math.floor(g.t / 60)).padStart(2, '0');
    const mm = String(g.t % 60).padStart(2, '0');
    return {
        leg: g.leg,
        time: `${hh}:${mm}`,
        riders: g.items.length,
        totalKm: all.totalKm,
        stops: all.stops.map((s, i) => {
            const l = byId[s.id];
            const key = `${s.type}:${s.id}`;
            const done = s.type === 'pickup' ? ['picked', 'dropped'].includes(l.state) : l.state === 'dropped';
            return {
                n: i + 1,
                type: s.type,
                subscriptionId: s.id,
                leg: l.leg,
                riderName: riderName(l.plan),
                phone: l.plan.riderPhone || l.plan.userId?.phone || null,
                purpose: l.plan.purpose || 'school',
                address: s.type === 'pickup' ? l.fromAddress : l.toAddress,
                lat: s.at[1],
                lng: s.at[0],
                legKm: s.legKm,
                cumKm: s.cumKm,
                done,
                next: !done && order[0] === key,
                etaMin: done ? null : eta[key] ?? null,
            };
        }),
    };
}

// For a parent: where their rider is in the driver's trip.
export function riderView(trips, planId, leg) {
    const trip = trips.find((t) => t.leg === leg && t.stops.some((s) => s.subscriptionId === String(planId)));
    if (!trip) return null;
    const pick = trip.stops.find((s) => s.subscriptionId === String(planId) && s.type === 'pickup');
    const drop = trip.stops.find((s) => s.subscriptionId === String(planId) && s.type === 'dropoff');
    const before = trip.stops.filter((s) => !s.done && s.n < pick.n).length;
    return {
        time: trip.time,
        sharedWith: trip.riders - 1,
        stopsBeforePickup: pick.done ? 0 : before,
        pickupEtaMin: pick.done ? null : pick.etaMin,
        dropoffEtaMin: drop.done ? null : drop.etaMin,
    };
}
