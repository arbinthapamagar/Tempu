import test from 'node:test';
import assert from 'node:assert/strict';
import { planRoute, fitsPool } from '../src/utils/poolRoute.js';
import { clashWith } from '../src/utils/subscriptionMatch.js';

// Along one road heading north to a school at lat 27.74.
const P = (lat, lng = 85.32) => [lng, lat];
const school = P(27.74);
const rider = (id, lat, lng) => ({ id, pickup: P(lat, lng), dropoff: school });

test('picks up in order along the way, then drops', () => {
    const riders = [rider('far', 27.70), rider('mid', 27.71), rider('near', 27.72)];
    const r = planRoute(riders, P(27.695));
    assert.deepEqual(r.stops.map((s) => `${s.type}:${s.id}`).slice(0, 3), ['pickup:far', 'pickup:mid', 'pickup:near']);
    assert.ok(r.stops.slice(3).every((s) => s.type === 'dropoff'));
    assert.ok(r.totalKm > 4 && r.totalKm < 6);
    assert.ok(r.stops[1].etaMin > r.stops[0].etaMin);
});

test('a rider on the way can join; one far off the route cannot', () => {
    const group = [rider('a', 27.70), rider('b', 27.71)];
    assert.equal(fitsPool(group, rider('c', 27.715, 85.322)).ok, true);
    const off = fitsPool(group, rider('x', 27.70, 85.40)); // ~8 km east
    assert.equal(off.ok, false);
    assert.equal(off.reason, 'Not on the way');
});

test('seats limit', () => {
    const group = [1, 2, 3, 4].map((i) => rider(`r${i}`, 27.70 + i * 0.002));
    assert.equal(fitsPool(group, rider('r5', 27.71)).reason, 'Vehicle full');
    assert.equal(fitsPool(group, rider('r5', 27.71), { capacity: 6 }).ok, true);
});

test('clash: same time and on the way shares; same time far away clashes', () => {
    const plan = (id, lat, lng, go = '07:30', back = '15:30') => ({
        _id: id, days: [0, 1, 2, 3, 4, 5], pickupTime: go, dropoffTime: back,
        pickup: { location: { coordinates: P(lat, lng) } }, dropoff: { location: { coordinates: school } },
    });
    const mine = plan('m', 27.71);
    assert.equal(clashWith(mine, [plan('o', 27.70, 85.32, '07:25', '15:35')]), null);
    assert.ok(clashWith(mine, [plan('o', 27.76, 85.36, '07:25', '15:35')])); // beyond the school, the other way
    assert.ok(clashWith(mine, [plan('o', 27.70, 85.32, '07:00', '15:30')])); // 30 min apart: can't share, can't do both
    assert.equal(clashWith(mine, [plan('o', 27.70, 85.32, '09:00', '17:00')]), null);
});
