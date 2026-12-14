// Standard fare floor (utils/fareCalc.js). node --test.
import test from 'node:test';
import assert from 'node:assert/strict';
import { computeStandardFare, fareMultipliers, nepalHour, minPerKmOf, DEFAULT_MIN_PER_KM } from '../src/utils/fareCalc.js';

// Today's local pricing: cost-based Tempu rate is only ~Rs 4.5/km.
const config = {
    fareMode: 'cost',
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

// Night rate, rain boost, demand tiers and the combined cap.
// Flat config so the per-km rate is exactly the Rs 15 floor; no VAT.
const flat = {
    fareMode: 'cost',
    electricityCost: 17, vatPercent: 0, commissionPercent: 10, profitMarginPercent: 20,
    premium: { multiplier: 1, label: 'Normal', applyToAllCities: true }, timeSlots: [],
    vehicles: { tuktuk: { efficiency: 12, maintenancePerKm: 2, baseFare: 30 } },
};
const fare = (cfg, o) => computeStandardFare(cfg, { vehicleType: 'tuktuk', distanceKm: 10, ...o });

test('nepalHour — UTC + 5:45', () => {
    assert.equal(nepalHour(new Date('2026-12-14T14:14:00Z')), 19);
    assert.equal(nepalHour(new Date('2026-12-14T14:15:00Z')), 20);
    assert.equal(nepalHour(new Date('2026-12-14T20:00:00Z')), 1);
});

test('night rate 1.3x from 20:00 to 06:00 by default (old docs without night)', () => {
    assert.equal(fare(flat, { hour: 12 }), 30 + 150);
    assert.equal(fare(flat, { hour: 20 }), 30 + 195);
    assert.equal(fare(flat, { hour: 2 }), 30 + 195);
    assert.equal(fare(flat, { hour: 6 }), 30 + 150);
    assert.equal(fare({ ...flat, night: { enabled: false } }, { hour: 22 }), 30 + 150);
    assert.equal(fare({ ...flat, night: { enabled: true, startHour: 22, endHour: 5, multiplier: 1.5 } }, { hour: 21 }), 30 + 150);
    assert.equal(fare({ ...flat, night: { enabled: true, startHour: 22, endHour: 5, multiplier: 1.5 } }, { hour: 23 }), 30 + 225);
});

test('night replaces the time slot (not charged twice)', () => {
    const pricey = { ...flat, vehicles: { tuktuk: { efficiency: 1, maintenancePerKm: 10, baseFare: 30 } } };
    // per km = 27 * 1.2 * 1.1 = 35.64
    const slots = [{ name: 'Late', startHour: 20, endHour: 6, multiplier: 1.5 }, { name: 'Day', startHour: 6, endHour: 20, multiplier: 1.2 }];
    const cfg = { ...pricey, timeSlots: slots };
    assert.equal(fare(cfg, { hour: 12 }), Math.round(30 + 35.64 * 1.2 * 10));
    assert.equal(fare(cfg, { hour: 23 }), Math.round(30 + 35.64 * 1.3 * 10)); // night, not 1.5 x 1.3
});

test('rain boost applies only until premium.until', () => {
    const now = new Date('2026-12-14T06:00:00Z'); // 11:45 Nepal
    const rain = (until) => ({ ...flat, premium: { multiplier: 1.2, label: 'Heavy Rain', applyToAllCities: true, until } });
    assert.equal(fare(rain(null), { now }), 30 + 180);
    assert.equal(fare(rain(new Date('2026-12-14T07:00:00Z')), { now }), 30 + 180);
    assert.equal(fare(rain(new Date('2026-12-14T05:00:00Z')), { now }), 30 + 150);
    const m = fareMultipliers(rain(null), { now });
    assert.deepEqual(m.weather, { multiplier: 1.2, label: 'Heavy Rain' });
    assert.equal(fareMultipliers(rain(new Date('2026-12-14T05:00:00Z')), { now }).weather, null);
});

test('demand tiers and the combined cap', () => {
    assert.equal(fare(flat, { hour: 12, surge: 1.5 }), 30 + 225);
    assert.equal(fare(flat, { hour: 12, surge: 2 }), 30 + 300);
    // night 1.3 x rain 1.5 x massive 2 = 3.9 -> capped at 3
    const cfg = { ...flat, premium: { multiplier: 1.5, label: 'Heavy Rain', applyToAllCities: true } };
    const m = fareMultipliers(cfg, { hour: 23, surge: 2 });
    assert.deepEqual(m, { night: 1.3, weather: { multiplier: 1.5, label: 'Heavy Rain' }, demand: 2, combined: 3, capped: true });
    assert.equal(fare(cfg, { hour: 23, surge: 2 }), 30 + 450);
    assert.equal(fare({ ...cfg, maxCombinedMultiplier: 2.5 }, { hour: 23, surge: 2 }), 30 + 375);
    assert.deepEqual(fareMultipliers(flat, { hour: 12 }), { night: 1, weather: null, demand: 1, combined: 1, capped: false });
});

import { computeFairFare, fairPerKmOf, DEFAULT_FAIR_PER_KM } from '../src/utils/fareCalc.js';

test('fair price: Rs 10 per km by default, longer trips cost more', () => {
    const cfg = { premium: { multiplier: 1 }, timeSlots: [], night: { enabled: false } };
    assert.equal(DEFAULT_FAIR_PER_KM, 10);
    assert.equal(computeStandardFare(cfg, { vehicleType: 'tuktuk', distanceKm: 9.8, hour: 12 }), 98);
    assert.equal(computeStandardFare(cfg, { vehicleType: 'scooter', distanceKm: 3, hour: 12 }), 30);
    assert.equal(computeStandardFare(cfg, { vehicleType: 'tuktuk_delivery', distanceKm: 0.4, hour: 12 }), 10); // 1 km minimum
    assert.ok(computeFairFare(cfg, { vehicleType: 'tuktuk', distanceKm: 12, hour: 12 }) > computeFairFare(cfg, { vehicleType: 'tuktuk', distanceKm: 6, hour: 12 }));
});

test('fair price: admin rate, per-vehicle rate and night x1.3', () => {
    assert.equal(fairPerKmOf({ fairPerKm: 12 }, 'tuktuk'), 12);
    assert.equal(fairPerKmOf({ fairPerKm: 12, vehicles: { scooter: { fairPerKm: 8 } } }, 'scooter'), 8);
    const cfg = { premium: { multiplier: 1 }, timeSlots: [] };
    assert.equal(computeStandardFare(cfg, { vehicleType: 'tuktuk', distanceKm: 10, hour: 22 }), 130);
});

import { mapNominatimReverse, mapGoogleReverse } from '../src/controller/geo.controller.js';

test('exact place name: prefers a named place, then road, then area', () => {
    assert.deepEqual(mapNominatimReverse({ name: 'Bhatbhateni Supermarket', address: { road: 'Tangal Marg', suburb: 'Naxal', city: 'Kathmandu' } }),
        { name: 'Bhatbhateni Supermarket', address: 'Bhatbhateni Supermarket, Tangal Marg, Naxal' });
    assert.equal(mapNominatimReverse({ address: { road: 'Ring Road', suburb: 'Sinamangal' } }).name, 'Ring Road');
    const g = mapGoogleReverse({ results: [
        { types: ['route'], formatted_address: 'Ring Rd, Kathmandu 44600, Nepal', address_components: [] },
        { types: ['point_of_interest'], formatted_address: 'Tribhuvan International Airport, Ring Rd, Kathmandu 44600, Nepal', address_components: [{ long_name: 'Tribhuvan International Airport', types: ['point_of_interest'] }] },
    ] });
    assert.equal(g.name, 'Tribhuvan International Airport');
    assert.equal(g.address, 'Tribhuvan International Airport, Ring Rd, Kathmandu');
});

test('exact place name: a business far from the point is not used', () => {
    const pt = { lat: 27.6969, lng: 85.3459 };
    const data = { results: [
        { types: ['point_of_interest', 'establishment'], formatted_address: 'Aakasbhairab Airlines, Dhumbarahi Marg, Kathmandu 44600, Nepal',
            geometry: { location: { lat: 27.7005, lng: 85.3459 } }, address_components: [{ long_name: 'Aakasbhairab Airlines', types: ['point_of_interest'] }] },
        { types: ['route'], formatted_address: 'Sinamangal Rd, Kathmandu 44600, Nepal', geometry: { location: { lat: 27.6969, lng: 85.3460 } }, address_components: [] },
    ] };
    assert.equal(mapGoogleReverse(data, pt).name, 'Sinamangal Rd');
    assert.equal(mapGoogleReverse(data, { lat: 27.7005, lng: 85.3459 }).name, 'Aakasbhairab Airlines');
});

import { distanceRouting, PUBLIC_OSRM } from '../src/models/mapSettings.model.js';

test('distance routing: free OSRM by default, own server or Google when set', () => {
    assert.deepEqual(distanceRouting({}), { provider: 'osrm', osrmBase: PUBLIC_OSRM });
    assert.equal(distanceRouting({ osrmUrl: 'http://10.0.0.5:5000/' }).osrmBase, 'http://10.0.0.5:5000');
    // Google map key alone doesn't switch distance to Google
    assert.equal(distanceRouting({ provider: 'google', googleMapsApiKey: 'k' }).provider, 'osrm');
    assert.equal(distanceRouting({ distanceProvider: 'google', googleMapsApiKey: 'k' }).key, 'k');
    assert.equal(distanceRouting({ distanceProvider: 'google', routingApiKey: 'r', googleMapsApiKey: 'k' }).key, 'r');
    assert.equal(distanceRouting({ distanceProvider: 'google' }).provider, 'osrm'); // no key yet
});
