import test from 'node:test';
import assert from 'node:assert/strict';
import { areaOf, standbyNeed, rankStandby, driverKmTo, drivesOn } from '../src/utils/standby.js';
import { isSuspended } from '../src/utils/subscriptionMatch.js';

test('areaOf: nearby points share an area, far ones do not', () => {
    const kot = areaOf([85.3456, 27.6786], 3);
    const kot2 = areaOf([85.3460, 27.6790], 3);
    const thamel = areaOf([85.31, 27.715], 3);
    assert.equal(kot.key, kot2.key);
    assert.notEqual(kot.key, thamel.key);
    assert.equal(kot.center.length, 2);
});

test('standbyNeed: 1 per 8 drivers, at least 1, counts distinct drivers', () => {
    const rides = [];
    for (let i = 0; i < 9; i++) rides.push({ areaKey: 'A', driverId: `d${i}` });
    rides.push({ areaKey: 'A', driverId: 'd0' }); // same driver, second plan
    rides.push({ areaKey: 'B', driverId: 'x' });
    rides.push({ areaKey: 'C', driverId: null }); // no driver yet: ignored
    const n = standbyNeed(rides, 8);
    assert.deepEqual(n.A, { drivers: 9, need: 2 });
    assert.deepEqual(n.B, { drivers: 1, need: 1 });
    assert.equal(n.C, undefined);
});

test('rankStandby: never-on-standby first, then least recent, then nearest', () => {
    const r = rankStandby([
        { id: 'recent', lastStandbyAt: new Date('2026-12-13'), km: 0.5 },
        { id: 'never-far', lastStandbyAt: null, km: 4 },
        { id: 'never-near', lastStandbyAt: null, km: 1 },
        { id: 'older', lastStandbyAt: new Date('2026-12-01'), km: 0.2 },
    ]);
    assert.deepEqual(r.map((x) => x.id), ['never-near', 'never-far', 'older', 'recent']);
});

test('driverKmTo uses route ends, skips [0,0] location', () => {
    const d = { subscriptionWork: { routes: [{ from: { location: { coordinates: [85.3456, 27.6786] } }, to: { location: { coordinates: [85.335, 27.6915] } } }] }, currentLocation: { coordinates: [0, 0] } };
    assert.ok(driverKmTo(d, [85.3456, 27.6786]) < 0.01);
    assert.equal(driverKmTo({ subscriptionWork: { routes: [] }, currentLocation: { coordinates: [0, 0] } }, [85.3, 27.7]), null);
});

test('drivesOn: cover wins, null cover means nobody', () => {
    const p = { primaryDriver: 'main', dayCovers: [{ date: '2026-12-15', coverDriver: 'cov' }, { date: '2026-12-16', coverDriver: null }] };
    assert.equal(drivesOn(p, '2026-12-14'), 'main');
    assert.equal(drivesOn(p, '2026-12-15'), 'cov');
    assert.equal(drivesOn(p, '2026-12-16'), null);
});

test('isSuspended', () => {
    assert.equal(isSuspended({ subscriptionWork: { suspendedUntil: new Date(Date.now() + 864e5) } }), true);
    assert.equal(isSuspended({ subscriptionWork: { suspendedUntil: new Date(Date.now() - 864e5) } }), false);
    assert.equal(isSuspended({ subscriptionWork: {} }), false);
});
