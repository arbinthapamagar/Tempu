// Levels, cancellation block and demand zones (pure rules). node --test.
import test from 'node:test';
import assert from 'node:assert/strict';
import { levelFor } from '../src/utils/levels.js';
import { cancelStanding } from '../src/utils/cancelPolicy.js';
import { demandZones, demandTier, surgeAt } from '../src/utils/demand.js';
import { computeStandardFare } from '../src/utils/fareCalc.js';

test('levelFor — Basic, Gold at 20, Platinum at 60, Diamond at 150', () => {
    assert.equal(levelFor(0).id, 'basic');
    assert.equal(levelFor(19).id, 'basic');
    assert.equal(levelFor(19).toNext, 1);
    assert.equal(levelFor(20).id, 'gold');
    assert.equal(levelFor(59).next.id, 'platinum');
    assert.equal(levelFor(60).id, 'platinum');
    assert.equal(levelFor(150).id, 'diamond');
    assert.equal(levelFor(400).next, null);
    assert.equal(levelFor(40).progress, 0.5);
});

test('cancelStanding — 3 in 24 h blocks for 30 min after the last', () => {
    const now = new Date('2026-12-10T12:00:00Z');
    const ago = (min) => new Date(now.getTime() - min * 60000);
    assert.deepEqual(
        { ...cancelStanding([ago(50), ago(20)], now), blockedUntil: null },
        { recent: 2, limit: 3, left: 1, blocked: false, blockedUntil: null }
    );
    const s = cancelStanding([ago(50), ago(20), ago(10)], now);
    assert.equal(s.blocked, true);
    assert.equal(s.blockedUntil.toISOString(), '2026-12-10T12:20:00.000Z');
    // last one 31 min ago -> block over
    assert.equal(cancelStanding([ago(90), ago(60), ago(31)], now).blocked, false);
    // older than 24 h don't count
    assert.equal(cancelStanding([ago(60 * 25), ago(20), ago(10)], now).recent, 2);
});

test('demandZones — busy at 2+ extra requests (1.5x), very busy at 5+ (2x)', () => {
    const at = (lat, lng) => ({ lat, lng });
    const reqs = [at(27.7321, 85.3441), at(27.7322, 85.3442), at(27.7323, 85.3443), at(27.7151, 85.3121)];
    const drivers = [at(27.7324, 85.3444), at(27.7152, 85.3122)];
    const zones = demandZones(reqs, drivers);
    const busy = zones.find((z) => z.requests === 3);
    assert.equal(busy.drivers, 1);
    assert.equal(busy.extra, 2);
    assert.equal(busy.tier, 'busy');
    assert.equal(busy.multiplier, 1.5);
    const calm = zones.find((z) => z.requests === 1);
    assert.equal(calm.multiplier, 1); // 1 request, 1 driver
    assert.equal(calm.tier, 'normal');
    assert.equal(surgeAt(zones, at(27.7325, 85.3445)), 1.5);
    assert.equal(surgeAt(zones, at(27.70, 85.30)), 1);
    const many = (n) => Array.from({ length: n }, () => at(27.7321, 85.3441));
    assert.equal(demandZones(many(1), [])[0].multiplier, 1);   // 1 extra
    assert.equal(demandZones(many(4), [])[0].multiplier, 1.5); // 4 extra
    assert.equal(demandZones(many(5), [])[0].multiplier, 2);   // 5 extra
    assert.equal(demandZones(many(10), [])[0].tier, 'massive');
});

test('demandTier / demandZones use the tier settings passed in', () => {
    const opts = { busyExtra: 1, busyMultiplier: 1.2, massiveExtra: 3, massiveMultiplier: 1.8 };
    assert.deepEqual(demandTier(0, opts), { tier: 'normal', multiplier: 1 });
    assert.deepEqual(demandTier(1, opts), { tier: 'busy', multiplier: 1.2 });
    assert.deepEqual(demandTier(3, opts), { tier: 'massive', multiplier: 1.8 });
    const pts = Array.from({ length: 3 }, () => ({ lat: 27.7321, lng: 85.3441 }));
    assert.equal(demandZones(pts, [], opts)[0].multiplier, 1.8);
    assert.equal(demandZones(pts.slice(0, 2), [], opts)[0].multiplier, 1.2);
});

test('surge raises the per-km part of the fare', () => {
    const config = { fareMode: 'cost', vatPercent: 0, vehicles: { tuktuk: { efficiency: 12, maintenancePerKm: 2, baseFare: 30 } }, timeSlots: [] };
    const normal = computeStandardFare(config, { vehicleType: 'tuktuk', distanceKm: 4, hour: 12 });
    const busy = computeStandardFare(config, { vehicleType: 'tuktuk', distanceKm: 4, hour: 12, surge: 2 });
    assert.equal(normal, 30 + 15 * 4);
    assert.equal(busy, 30 + 30 * 4);
    // combined cap (default 3x)
    assert.equal(computeStandardFare(config, { vehicleType: 'tuktuk', distanceKm: 4, hour: 12, surge: 5 }), 30 + 45 * 4);
    // Fair price: Rs 10/km x busy area x1.5
    assert.equal(computeStandardFare({ timeSlots: [] }, { vehicleType: 'tuktuk', distanceKm: 4, hour: 12, surge: 1.5 }), 60);
});
