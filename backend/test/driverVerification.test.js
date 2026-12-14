import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sectionsFor, summary, sectionForDoc, sectionsForFields } from '../src/utils/driverVerification.js';

const driver = (extra = {}) => ({
    vehicleType: 'tuktuk', vehicleModel: 'Safa', vehiclePlate: 'BA 1 PA 2', licenseNumber: 'L1', licenseExpiry: new Date('2030-01-01'),
    verification: {}, ...extra,
});
const doc = (type, status = 'pending') => ({ _id: type, type, fileUrl: `u/${type}`, status });

test('sections: missing until required files are sent', () => {
    const s = sectionsFor(driver(), []);
    const by = Object.fromEntries(s.map((x) => [x.key, x]));
    assert.equal(by.vehicle.status, 'pending');
    assert.equal(by.selfie.status, 'missing');
    assert.deepEqual(by.licence.missing, ['Licence (front)']);
    assert.equal(summary(s).allApproved, false);
});

test('rejected section keeps its reason even with files missing', () => {
    const s = sectionsFor(driver({ verification: { photos: { status: 'rejected', reason: 'Plate not visible' } } }), []);
    const p = s.find((x) => x.key === 'photos');
    assert.equal(p.status, 'rejected');
    assert.equal(p.reason, 'Plate not visible');
});

test('all approved', () => {
    const v = Object.fromEntries(['selfie', 'vehicle', 'licence', 'bluebook', 'photos', 'identity'].map((k) => [k, { status: 'approved' }]));
    const docs = ['profile_photo', 'driving_license', 'bluebook', 'vehicle_front', 'vehicle_back', 'vehicle_left', 'vehicle_right', 'citizenship', 'police_clearance'].map((t) => doc(t, 'approved'));
    assert.equal(summary(sectionsFor(driver({ verification: v }), docs)).allApproved, true);
});

test('maps files and fields to sections', () => {
    assert.equal(sectionForDoc('driving_license_back'), 'licence');
    assert.equal(sectionForDoc('insurance'), 'bluebook');
    assert.deepEqual(sectionsForFields(['vehiclePlate', 'licenseExpiry']), ['vehicle', 'licence']);
});
