// Standard fare floor (utils/fareCalc.js). node --test.
import test from 'node:test';
import assert from 'node:assert/strict';
import { computeStandardFare, minPerKmOf, DEFAULT_MIN_PER_KM } from '../src/utils/fareCalc.js';

// Today's local pricing: cost-based Tempu rate is only ~Rs 4.5/km.
const config = {
    electricityCost: 17, vatPercent: 13, commissionPercent: 10, profitMarginPercent: 20,
    premium: { multiplier: 1, applyToAllCities: true }, timeSlots: [],
    vehicles: { tuktuk: { efficiency: 12, maintenancePerKm: 2, baseFare: 30 } },
};

test('minPerKmOf — default 15, config value wins, junk falls back', () => {
    assert.equal(DEFAULT_MIN_PER_KM, 15);
    assert.equal(minPerKmOf({}), 15);
    assert.equal(minPerKmOf({ minPerKm: 20 }), 20);
    assert.equal(minPerKmOf({ minPerKm: 0 }), 0);
    assert.equal(minPerKmOf({ minPerKm: 'x' }), 15);
});

test('per-km rate is raised to the Rs 15 minimum', () => {
    // 5 km: (30 base + 15 * 5) * 1.13 VAT = 118.65 -> 119
    assert.equal(computeStandardFare(config, { vehicleType: 'tuktuk', distanceKm: 5, hour: 12 }), 119);
});

test('a higher configured minimum is used', () => {
    // (30 + 20 * 5) * 1.13 = 146.9 -> 147
    assert.equal(computeStandardFare({ ...config, minPerKm: 20 }, { vehicleType: 'tuktuk', distanceKm: 5, hour: 12 }), 147);
});

test('a rate already above the minimum is not lowered', () => {
    const pricey = { ...config, vehicles: { tuktuk: { efficiency: 1, maintenancePerKm: 10, baseFare: 30 } } };
    // per km = (17 + 10) * 1.2 * 1.1 = 35.64 > 15
    const fare = computeStandardFare(pricey, { vehicleType: 'tuktuk', distanceKm: 5, hour: 12 });
    assert.equal(fare, Math.round((30 + 35.64 * 5) * 1.13));
});
