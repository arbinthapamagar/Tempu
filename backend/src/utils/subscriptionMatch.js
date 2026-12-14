// Matching drivers to monthly school plans, and covering a day when the
// assigned driver is off (sick, vehicle problem...). Pure helpers here are
// unit tested in test/subscription.test.js.
import { metresBetween } from '../config/dispatch.js';
import { levelFor } from './levels.js';

import { POOL, fitsPool } from './poolRoute.js';

const NEPAL_TZ = 'Asia/Kathmandu';

// "YYYY-MM-DD" for a moment, in Nepal time.
export function nepalDate(d = new Date()) {
    return new Intl.DateTimeFormat('en-CA', { timeZone: NEPAL_TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

export function isDateString(s) {
    return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
}

// Does the plan run on this date (its weekdays)? Plans with no days set run daily.
export function runsOn(plan, date) {
    const days = plan.days;
    if (!Array.isArray(days) || days.length === 0) return true;
    const dow = new Date(`${date}T00:00:00Z`).getUTCDay();
    return days.includes(dow);
}

// "07:30" -> 450. Returns null for anything else.
export function minutesOf(hhmm) {
    const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || '').trim());
    if (!m) return null;
    const h = Number(m[1]);
    const min = Number(m[2]);
    if (h > 23 || min > 59) return null;
    return h * 60 + min;
}

// Is the time inside any of the driver's free slots? No time on the plan,
// or no slots set by the driver, counts as fine.
export function slotCovers(slots, hhmm) {
    const t = minutesOf(hhmm);
    if (t == null || !Array.isArray(slots) || slots.length === 0) return true;
    return slots.some((s) => {
        const a = minutesOf(s.start);
        const b = minutesOf(s.end);
        return a != null && b != null && t >= a && t <= b;
    });
}

// Monthly plans are Tempu only.
export const PLAN_VEHICLE = 'tuktuk';

function km(a, b) {
    return metresBetween(a, b) / 1000;
}

// How well one of the driver's preferred routes fits the plan's route.
// A route matches when its start is near the plan's pickup and its end (if
// set) is near the drop-off, in either direction (morning there, evening
// back). Returns { route, km, inside } for the best route, or null.
export function bestRoute(routes, pickupLngLat, dropoffLngLat) {
    let best = null;
    for (const r of routes || []) {
        const from = r.from?.location?.coordinates;
        const to = r.to?.location?.coordinates;
        if (!from || from.length !== 2) continue;
        const radius = Number(r.radiusKm) || 0;
        const ways = [[pickupLngLat, dropoffLngLat], [dropoffLngLat, pickupLngLat]];
        for (const [a, b] of ways) {
            const startKm = km(from, a);
            const endKm = to && to.length === 2 ? km(to, b) : 0;
            const total = startKm + endKm;
            const inside = startKm <= radius && endKm <= radius;
            if (!best || (inside && !best.inside) || (inside === best.inside && total < best.km)) {
                best = { route: r, km: total, inside };
            }
        }
    }
    return best;
}

// Ranks one driver for one plan. Returns null if the driver can't take it.
//   driver: Driver doc (with subscriptionWork, rating, totalRides, vehicleType)
//   plan:   Subscription doc
//   load:   number of active plans this driver already has as main driver
export function scoreDriver(driver, plan, load = 0) {
    const w = driver.subscriptionWork || {};
    if (!w.enabled || driver.status !== 'approved') return null;
    if (driver.vehicleType !== PLAN_VEHICLE) return null;
    if (isSuspended(driver)) return null;
    const fit = bestRoute(w.routes, plan.pickup.location.coordinates, plan.dropoff.location.coordinates);
    if (!fit || !fit.inside) return null;
    if (!slotCovers(w.slots, plan.pickupTime) || !slotCovers(w.slots, plan.dropoffTime)) return null;
    const max = Number(w.maxRiders) || 4;
    if (load >= max) return null;
    // Closer is better; rating and experience break ties.
    const score = fit.km * 10 - (Number(driver.rating) || 0) * 3 - Math.min(Number(driver.totalRides) || 0, 300) / 100;
    return {
        km: Math.round(fit.km * 10) / 10,
        routeLabel: fit.route.label || 'Preferred route',
        load,
        maxRiders: max,
        level: levelFor(driver.totalRides).id,
        score,
    };
}

// First backup who is approved and not off that day, else null.
export function pickCover(backups, offDriverIds) {
    const off = new Set((offDriverIds || []).map(String));
    return (backups || []).find((d) => d && d.status === 'approved' && !off.has(String(d._id))) || null;
}

// Monthly price for a plan: the standard Tempu fare for the route (no surge,
// daytime rate), times the rides in a month, less the plan discount.
export const PLAN_DISCOUNT = 0.1; // 10% off paying ride by ride
export function monthlyQuote(perRide, { days = [0, 1, 2, 3, 4, 5], roundTrip = true } = {}) {
    const fare = Math.max(0, Math.round(Number(perRide) || 0));
    const daysPerMonth = Math.round(((days.length || 7) / 7) * 30);
    const ridesPerMonth = daysPerMonth * (roundTrip ? 2 : 1);
    const full = fare * ridesPerMonth;
    return {
        perRide: fare,
        daysPerMonth,
        ridesPerMonth,
        fullPrice: full,
        discountPercent: PLAN_DISCOUNT * 100,
        monthlyPrice: Math.round((full * (1 - PLAN_DISCOUNT)) / 10) * 10,
    };
}

export function cleanDays(days) {
    if (!Array.isArray(days)) return [0, 1, 2, 3, 4, 5];
    const out = [...new Set(days.map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort();
    return out.length ? out : [0, 1, 2, 3, 4, 5];
}

// Adds a line to the plan's history (kept to the last 200 lines).
export function addHistory(plan, { action, by = 'system', byName = null }) {
    plan.history = [...(plan.history || []), { at: new Date(), action, by, byName }].slice(-200);
}

// Do two plans need the same driver at about the same time? True when they
// share a weekday and any of their ride times are within `windowMin`.
export function timesClash(a, b, windowMin = 45) {
    const daysA = a.days?.length ? a.days : [0, 1, 2, 3, 4, 5, 6];
    const daysB = b.days?.length ? b.days : [0, 1, 2, 3, 4, 5, 6];
    if (!daysA.some((d) => daysB.includes(d))) return false;
    const ta = [a.pickupTime, a.dropoffTime].map(minutesOf).filter((t) => t != null);
    const tb = [b.pickupTime, b.dropoffTime].map(minutesOf).filter((t) => t != null);
    return ta.some((x) => tb.some((y) => Math.abs(x - y) < windowMin));
}

// One leg of a plan as a pool rider. leg 'go' = pickup -> drop-off at
// pickupTime; 'back' = drop-off -> pickup at dropoffTime.
export function legRider(plan, leg) {
    const a = plan.pickup?.location?.coordinates;
    const b = plan.dropoff?.location?.coordinates;
    if (!a || !b) return null;
    return { id: String(plan._id), pickup: leg === 'go' ? a : b, dropoff: leg === 'go' ? b : a };
}

// First plan in `others` that this driver can't do together with `plan`,
// or null. Rides close in time (POOL.windowMin) can share the vehicle when
// every rider's detour stays small and seats allow; other rides within the
// clash window still clash.
export function clashWith(plan, others, { capacity = 4 } = {}) {
    const list = (others || []).filter((o) => String(o._id) !== String(plan._id) && timesClash(plan, o));
    if (!list.length) return null;
    const legs = [['go', 'pickupTime'], ['back', 'dropoffTime']];
    const sharesDay = (o) => {
        const da = plan.days?.length ? plan.days : [0, 1, 2, 3, 4, 5, 6];
        const db = o.days?.length ? o.days : [0, 1, 2, 3, 4, 5, 6];
        return da.some((d) => db.includes(d));
    };
    const near = (x, y, w) => x != null && y != null && Math.abs(x - y) < w;
    for (const o of list) {
        if (!sharesDay(o)) continue;
        for (const [leg, f] of legs) {
            for (const [leg2, f2] of legs) {
                const t1 = minutesOf(plan[f]);
                const t2 = minutesOf(o[f2]);
                if (!near(t1, t2, 45)) continue;
                // Different direction, or not close enough in time to ride together.
                if (leg !== leg2 || !near(t1, t2, POOL.windowMin + 1)) return o;
            }
        }
    }
    // Same-direction rides close in time: check the whole group fits.
    for (const [leg, f] of legs) {
        const t = minutesOf(plan[f]);
        const group = list.filter((o) => sharesDay(o) && minutesOf(o[f]) != null && Math.abs(minutesOf(o[f]) - t) <= POOL.windowMin);
        if (!group.length) continue;
        const me = legRider(plan, leg);
        const riders = group.map((o) => legRider(o, leg));
        if (!me || riders.some((r) => !r)) return group[0];
        if (!fitsPool(riders, me, { capacity }).ok) return group[0];
    }
    return null;
}

// ---- Passenger skip days and no-shows ----
export const SKIP_NOTICE_MIN = 60; // skip at least 1 hour before the ride
export const SKIP_CREDITS_PER_MONTH = 4; // whole-day skips added back each month
export const DRIVER_LATE_MIN = 15; // "driver didn't come" after this many minutes

// Nepal date and minutes since midnight right now.
export function nepalNow(d = new Date()) {
    const parts = new Intl.DateTimeFormat('en-GB', { timeZone: NEPAL_TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(d);
    const get = (t) => Number(parts.find((p) => p.type === t)?.value);
    return { date: nepalDate(d), minutes: get('hour') * 60 + get('minute') };
}

// The ride times a plan has: go always, return only for round trips.
export function legsOf(plan) {
    return plan.dropoffTime ? ['go', 'return'] : ['go'];
}

export function legTime(plan, leg) {
    return minutesOf(leg === 'return' ? plan.dropoffTime : plan.pickupTime);
}

// Minutes from now until a leg on `date` (negative once it has passed).
// Days are whole: anything after today is far enough away.
export function minutesUntil(plan, date, leg, now = nepalNow()) {
    if (date > now.date) return Infinity;
    if (date < now.date) return -Infinity;
    const t = legTime(plan, leg);
    return t == null ? -Infinity : t - now.minutes;
}

// Which legs a skip covers. "both" on a one-way plan is just "go".
export function skipLegs(plan, legs) {
    const all = legsOf(plan);
    if (legs === 'both') return all;
    return all.includes(legs) ? [legs] : [];
}

export function skippedLegs(plan, date) {
    const s = (plan.skips || []).find((x) => x.date === date);
    return s ? skipLegs(plan, s.legs) : [];
}

// How many skips this month already pushed the end date back.
export function creditsUsed(plan, date) {
    const month = date.slice(0, 7);
    return (plan.skips || []).filter((x) => x.extended && x.date.slice(0, 7) === month).length;
}

// Can the passenger skip these legs now, and does the plan get a day back?
// Returns { ok, error, legs, extend }.
export function checkSkip(plan, date, legs, now = nepalNow()) {
    if (plan.status !== 'active') return { ok: false, error: 'Only an active plan can skip days' };
    if (!runsOn(plan, date)) return { ok: false, error: 'There is no ride that day' };
    if (new Date(`${date}T00:00:00Z`) > new Date(plan.endDate)) return { ok: false, error: 'That day is after the plan ends' };
    const want = skipLegs(plan, legs);
    if (!want.length) return { ok: false, error: 'This plan has no return ride' };
    const late = want.find((l) => minutesUntil(plan, date, l, now) < SKIP_NOTICE_MIN);
    if (late) return { ok: false, error: `Too late to skip the ${late === 'go' ? 'going' : 'return'} ride. Skip at least 1 hour before.` };
    const whole = want.length === legsOf(plan).length;
    const extend = whole && creditsUsed(plan, date) < SKIP_CREDITS_PER_MONTH;
    return { ok: true, legs: want.length === legsOf(plan).length ? 'both' : want[0], extend, whole };
}

// Adds (or removes, with -1) whole days to the plan's end date.
export function shiftEnd(plan, days) {
    plan.endDate = new Date(new Date(plan.endDate).getTime() + days * 864e5);
}

// Off monthly work for now (too many "driver didn't come" reports)?
export function isSuspended(driver, now = new Date()) {
    const until = driver?.subscriptionWork?.suspendedUntil;
    return !!until && new Date(until) > now;
}
