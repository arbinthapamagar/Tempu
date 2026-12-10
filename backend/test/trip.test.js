// Trip lifecycle rules (utils/tripFlow.js). Dependency-free, node --test.
import test from 'node:test';
import assert from 'node:assert/strict';
import { canTransition, startSource, arrivalChange } from '../src/utils/tripFlow.js';

test('canTransition — forward path a driver walks', () => {
    assert.equal(canTransition('accepted', 'arriving'), true);
    assert.equal(canTransition('arriving', 'started'), true);
    assert.equal(canTransition('started', 'completed'), true);
});

test('canTransition — no skipping or going back', () => {
    assert.equal(canTransition('accepted', 'started'), false);
    assert.equal(canTransition('accepted', 'completed'), false);
    assert.equal(canTransition('started', 'arriving'), false);
    assert.equal(canTransition('completed', 'started'), false);
    assert.equal(canTransition('cancelled', 'arriving'), false);
    assert.equal(canTransition('pending', 'arriving'), false);
});

test('startSource — only "auto" is kept, anything else is a driver tap', () => {
    assert.equal(startSource('auto'), 'auto');
    assert.equal(startSource('driver'), 'driver');
    assert.equal(startSource(undefined), 'driver');
    assert.equal(startSource('admin'), 'driver');
});

test('arrivalChange — accepted trip moves to arriving and is marked', () => {
    assert.deepEqual(arrivalChange({ status: 'accepted', arrivedAt: null }), { ok: true, already: false, setArriving: true });
});

test('arrivalChange — arriving trip is marked without a status change', () => {
    assert.deepEqual(arrivalChange({ status: 'arriving', arrivedAt: null }), { ok: true, already: false, setArriving: false });
});

test('arrivalChange — second call is a no-op', () => {
    assert.deepEqual(arrivalChange({ status: 'arriving', arrivedAt: new Date() }), { ok: true, already: true, setArriving: false });
});

test('arrivalChange — refused once the trip has started or ended', () => {
    for (const status of ['pending', 'started', 'completed', 'cancelled']) {
        assert.equal(arrivalChange({ status, arrivedAt: null }).ok, false, status);
    }
    assert.equal(arrivalChange(null).ok, false);
});
