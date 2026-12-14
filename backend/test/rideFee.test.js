// Tempu fee on each ride (utils/rideFee.js). Dependency-free, node --test.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
    computeRideFee, rideFeeNote, driverNet, netPerKm, feePercent, minTopup, topupBlockReason,
} from '../src/utils/rideFee.js';

test('default is 5% of the agreed fare', () => {
    assert.equal(computeRideFee(150, 1), 7.5);
    assert.equal(computeRideFee(150, 50, {}), 7.5);
    assert.equal(computeRideFee(99, 3), 4.95);
    assert.equal(computeRideFee(0, 1), 0);
});

test('older pricing docs without percent still get 5%', () => {
    const old = { threshold: 80, introRides: 10, introBelow: 5, introAbove: 10, laterBelow: 3, laterAbove: 6 };
    assert.equal(computeRideFee(200, 1, old), 10);
    assert.equal(feePercent(old), 5);
    assert.equal(minTopup(old), 50);
    assert.equal(feePercent(null), 5);
});

test('admin percent is used and rounded to 2 decimals', () => {
    assert.equal(computeRideFee(133, 1, { percent: 7 }), 9.31);
    assert.equal(computeRideFee(101, 1, { percent: 3.3 }), 3.33);
});

test('percent 0 falls back to the flat per-ride amounts', () => {
    const cfg = { percent: 0 };
    assert.equal(computeRideFee(50, 1, cfg), 5);
    assert.equal(computeRideFee(100, 10, cfg), 10);
    assert.equal(computeRideFee(50, 11, cfg), 3);
    assert.equal(computeRideFee(100, 11, cfg), 6);
});

test('fee note text', () => {
    assert.equal(rideFeeNote(150, 4), 'Tempu fee 5% of NPR 150');
    assert.equal(rideFeeNote(150, 4, { percent: 0 }), 'Per-ride fee (ride #4, fare NPR 150)');
});

test('take-home and per km', () => {
    assert.equal(driverNet(150, 7.5), 142.5);
    assert.equal(netPerKm(142.5, 5), 28.5);
    assert.equal(netPerKm(100, 0), null);
    assert.equal(netPerKm(100, null), null);
});

test('top-up gate for going online and bidding', () => {
    assert.equal(topupBlockReason(50, 50), null);
    assert.equal(topupBlockReason(80, 50), null);
    assert.match(topupBlockReason(20, 50), /need at least Rs 50 .* have Rs 20\. Tempu takes 5% of each fare/);
    assert.match(topupBlockReason(undefined, 50), /have Rs 0/);
    assert.equal(topupBlockReason(7.5, 7.5, {}, 'bid'), null);
    assert.match(topupBlockReason(-4, 7.5, {}, 'bid'), /Top up to bid\. This fare needs Rs 7\.5/);
});
