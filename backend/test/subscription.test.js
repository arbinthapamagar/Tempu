// Monthly plans: driver matching, sick-day cover choice, price, days.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
    minutesOf, slotCovers, bestRoute, scoreDriver, pickCover, runsOn, monthlyQuote, cleanDays,
} from '../src/utils/subscriptionMatch.js';

// Kathmandu points [lng, lat]
const KOTESHWOR = [85.3456, 27.6786];
const BANESHWOR = [85.3350, 27.6915];
const THAMEL = [85.3100, 27.7150];
const BOUDHA = [85.3620, 27.7215];

const place = (c, name = '') => ({ name, location: { type: 'Point', coordinates: c } });
const plan = (from, to, extra = {}) => ({
    pickup: { address: 'A', location: { coordinates: from } },
    dropoff: { address: 'B', location: { coordinates: to } },
    pickupTime: '07:30', dropoffTime: '16:00', vehicleType: 'tuktuk', ...extra,
});
const driver = (routes, extra = {}) => ({
    _id: 'd1', status: 'approved', vehicleType: 'tuktuk', rating: 4.5, totalRides: 40,
    subscriptionWork: { enabled: true, routes, slots: [{ start: '06:30', end: '09:00' }, { start: '15:00', end: '18:00' }], maxRiders: 4 },
    ...extra,
});

test('minutesOf parses HH:MM and rejects junk', () => {
    assert.equal(minutesOf('07:30'), 450);
    assert.equal(minutesOf('24:00'), null);
    assert.equal(minutesOf('7.30'), null);
});

test('slotCovers: inside, outside, and no slots means any time', () => {
    const slots = [{ start: '06:30', end: '09:00' }];
    assert.equal(slotCovers(slots, '07:00'), true);
    assert.equal(slotCovers(slots, '10:00'), false);
    assert.equal(slotCovers([], '23:00'), true);
});

test('bestRoute matches either direction of the plan', () => {
    const routes = [{ from: place(KOTESHWOR), to: place(BANESHWOR), radiusKm: 1 }];
    assert.equal(bestRoute(routes, KOTESHWOR, BANESHWOR).inside, true);
    assert.equal(bestRoute(routes, BANESHWOR, KOTESHWOR).inside, true);
    assert.equal(bestRoute(routes, THAMEL, BOUDHA).inside, false);
});

test('bestRoute with no end point only needs the start nearby', () => {
    const routes = [{ from: place(KOTESHWOR), radiusKm: 1 }];
    assert.equal(bestRoute(routes, KOTESHWOR, THAMEL).inside, true);
});

test('scoreDriver: fits; wrong vehicle, off times, full or not signed up do not', () => {
    const routes = [{ from: place(KOTESHWOR), to: place(BANESHWOR), radiusKm: 2 }];
    const p = plan(KOTESHWOR, BANESHWOR);
    assert.ok(scoreDriver(driver(routes), p, 0));
    assert.equal(scoreDriver(driver(routes, { vehicleType: 'scooter' }), p, 0), null);
    assert.equal(scoreDriver(driver(routes), plan(KOTESHWOR, BANESHWOR, { pickupTime: '11:00' }), 0), null);
    assert.equal(scoreDriver(driver(routes), p, 4), null);
    assert.equal(scoreDriver(driver(routes, { subscriptionWork: { enabled: false, routes } }), p, 0), null);
    assert.equal(scoreDriver(driver(routes, { status: 'pending' }), p, 0), null);
});

test('scoreDriver ranks the closer route first', () => {
    const near = driver([{ from: place(KOTESHWOR), to: place(BANESHWOR), radiusKm: 3 }]);
    const far = driver([{ from: place([85.352, 27.684]), to: place([85.342, 27.697]), radiusKm: 3 }]);
    const p = plan(KOTESHWOR, BANESHWOR);
    assert.ok(scoreDriver(near, p).score < scoreDriver(far, p).score);
});

test('pickCover skips backups who are off or not approved', () => {
    const b1 = { _id: 'b1', status: 'approved' };
    const b2 = { _id: 'b2', status: 'suspended' };
    const b3 = { _id: 'b3', status: 'approved' };
    assert.equal(pickCover([b1, b2, b3], ['b1'])._id, 'b3');
    assert.equal(pickCover([b1], ['b1']), null);
    assert.equal(pickCover([], []), null);
});

test('runsOn follows the plan weekdays', () => {
    // 2026-12-19 is a Saturday.
    assert.equal(runsOn({ days: [0, 1, 2, 3, 4, 5] }, '2026-12-19'), false);
    assert.equal(runsOn({ days: [6] }, '2026-12-19'), true);
    assert.equal(runsOn({ days: [] }, '2026-12-19'), true);
});

test('monthlyQuote: Sun-Fri round trip with 10% off', () => {
    const q = monthlyQuote(100, { days: [0, 1, 2, 3, 4, 5], roundTrip: true });
    assert.equal(q.daysPerMonth, 26);
    assert.equal(q.ridesPerMonth, 52);
    assert.equal(q.fullPrice, 5200);
    assert.equal(q.monthlyPrice, 4680);
    assert.equal(monthlyQuote(100, { days: [1], roundTrip: false }).ridesPerMonth, 4);
});

test('cleanDays drops junk and repeats', () => {
    assert.deepEqual(cleanDays([1, 1, 9, '2']), [1, 2]);
    assert.deepEqual(cleanDays('x'), [0, 1, 2, 3, 4, 5]);
});

import { timesClash, clashWith, addHistory } from '../src/utils/subscriptionMatch.js';

test('timesClash: same weekday and times within 45 min', () => {
    const a = { days: [1, 2], pickupTime: '07:30', dropoffTime: '15:30' };
    assert.equal(timesClash(a, { days: [2], pickupTime: '07:45' }), true);
    assert.equal(timesClash(a, { days: [2], pickupTime: '09:00' }), false);
    assert.equal(timesClash(a, { days: [5], pickupTime: '07:30' }), false);
    assert.equal(timesClash(a, { days: [1], pickupTime: '12:00', dropoffTime: '15:10' }), true);
});

test('clashWith ignores the plan itself', () => {
    const p = { _id: 'p1', days: [1], pickupTime: '07:30' };
    assert.equal(clashWith(p, [p]), null);
    assert.equal(clashWith(p, [{ _id: 'p2', days: [1], pickupTime: '07:40' }])._id, 'p2');
});

test('addHistory appends and keeps the last 200', () => {
    const plan = { history: Array.from({ length: 200 }, (_, i) => ({ action: String(i) })) };
    addHistory(plan, { action: 'new', by: 'admin', byName: 'Ops' });
    assert.equal(plan.history.length, 200);
    assert.equal(plan.history.at(-1).action, 'new');
    assert.equal(plan.history[0].action, '1');
});
