// Shared monthly rides: one driver carries several riders who travel at
// about the same time. planRoute finds the shortest stop order (every rider
// picked up before being dropped off) and fitsPool checks that adding a rider
// keeps everyone's detour small: no "pick A, drive far to B, come back".
import { metresBetween } from '../config/dispatch.js';

export const POOL = {
    windowMin: 20, // rides within 20 minutes can share the vehicle
    detourFactor: 1.5, // a rider may ride at most 1.5x their direct distance
    detourExtraKm: 1.5, // ...plus 1.5 km
    maxExtraKm: 3, // one more rider adds at most 3 km to the driver's route
    speedKmh: 18, // Kathmandu average, for arrival times
    stopMin: 2, // minutes per stop
    exactUpTo: 6, // exact search up to 6 riders, then nearest-next
};

const km = (a, b) => metresBetween(a, b) / 1000;
const r1 = (n) => Math.round(n * 10) / 10;

// riders: [{ id, pickup:[lng,lat], dropoff:[lng,lat] }]; start: [lng,lat] or null.
// Returns { stops:[{ type, id, at, legKm, cumKm, etaMin }], totalKm, rides:{ id:{ rideKm, directKm } } }.
export function planRoute(riders, start = null, opts = POOL) {
    const n = riders.length;
    if (!n) return { stops: [], totalKm: 0, rides: {} };
    const pts = [...riders.map((r) => r.pickup), ...riders.map((r) => r.dropoff)]; // 0..n-1 pickups, n..2n-1 drop-offs
    const d = (i, j) => km(pts[i], pts[j]);
    const fromStart = (i) => (start ? km(start, pts[i]) : 0);
    let order;
    if (n <= opts.exactUpTo) {
        // State: picked mask, dropped mask, last stop. Memoised shortest finish.
        const memo = new Map();
        const full = (1 << n) - 1;
        const best = (picked, dropped, last) => {
            if (dropped === full) return { cost: 0, next: null };
            const key = `${picked},${dropped},${last}`;
            if (memo.has(key)) return memo.get(key);
            let out = { cost: Infinity, next: null };
            for (let i = 0; i < n; i++) {
                const bit = 1 << i;
                let stop = null;
                if (!(picked & bit)) stop = i;
                else if (!(dropped & bit)) stop = n + i;
                if (stop === null) continue;
                const step = last === -1 ? fromStart(stop) : d(last, stop);
                const rest = stop < n ? best(picked | bit, dropped, stop) : best(picked, dropped | bit, stop);
                if (step + rest.cost < out.cost) out = { cost: step + rest.cost, next: stop };
            }
            memo.set(key, out);
            return out;
        };
        order = [];
        let picked = 0; let dropped = 0; let last = -1;
        while (dropped !== full) {
            const stop = best(picked, dropped, last).next;
            order.push(stop);
            if (stop < n) picked |= 1 << stop; else dropped |= 1 << (stop - n);
            last = stop;
        }
    } else {
        // Many riders: nearest allowed stop each time.
        order = [];
        const done = new Set();
        let last = -1;
        while (order.length < 2 * n) {
            let pick = null; let bestKm = Infinity;
            for (let s = 0; s < 2 * n; s++) {
                if (done.has(s) || (s >= n && !done.has(s - n))) continue;
                const k = last === -1 ? fromStart(s) : d(last, s);
                if (k < bestKm) { bestKm = k; pick = s; }
            }
            order.push(pick); done.add(pick); last = pick;
        }
    }
    const stops = [];
    let cum = 0; let mins = 0; let prev = -1;
    const onAt = {};
    const rides = {};
    for (const s of order) {
        const leg = prev === -1 ? fromStart(s) : d(prev, s);
        cum += leg;
        mins += (leg / opts.speedKmh) * 60 + (stops.length ? opts.stopMin : 0);
        const rider = riders[s % n];
        const type = s < n ? 'pickup' : 'dropoff';
        if (type === 'pickup') onAt[rider.id] = cum;
        else rides[rider.id] = { rideKm: r1(cum - onAt[rider.id]), directKm: r1(km(rider.pickup, rider.dropoff)) };
        stops.push({ type, id: rider.id, at: type === 'pickup' ? rider.pickup : rider.dropoff, legKm: r1(leg), cumKm: r1(cum), etaMin: Math.round(mins) });
        prev = s;
    }
    return { stops, totalKm: r1(cum), rides };
}

// Is every rider's trip in this shared route short enough?
export function detourOk(route, riders, opts = POOL) {
    for (const r of riders) {
        const x = route.rides[r.id];
        if (!x) return false;
        if (x.rideKm > km(r.pickup, r.dropoff) * opts.detourFactor + opts.detourExtraKm) return false;
    }
    return true;
}

// Can `rider` join `group` (riders already sharing that time)?
export function fitsPool(group, rider, { capacity = 4, ...rest } = {}) {
    const opts = { ...POOL, ...rest };
    if (group.length + 1 > capacity) return { ok: false, reason: 'Vehicle full' };
    const all = [...group, rider];
    const route = planRoute(all, null, opts);
    if (!detourOk(route, all, opts)) return { ok: false, reason: 'Not on the way' };
    const extraKm = group.length ? r1(route.totalKm - planRoute(group, null, opts).totalKm) : 0;
    if (extraKm > opts.maxExtraKm) return { ok: false, reason: 'Not on the way', extraKm };
    return { ok: true, extraKm, route };
}
