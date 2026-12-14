// Driver sign-up is checked section by section. Each section holds details
// (fields on the driver) and/or documents. The admin approves or rejects
// each section with a reason; a driver who changes anything in a section
// sends it back for review. The driver can be approved once every section is.

export const SECTIONS = [
    {
        key: 'selfie',
        label: 'Your photo',
        fields: [],
        docs: [{ type: 'profile_photo', label: 'Selfie', required: true }],
    },
    {
        key: 'vehicle',
        label: 'Vehicle details',
        fields: ['vehicleType', 'vehicleModel', 'vehiclePlate', 'vehicleColor', 'vehicleYear'],
        requiredFields: ['vehicleType', 'vehicleModel', 'vehiclePlate'],
        docs: [],
    },
    {
        key: 'licence',
        label: 'Driving licence',
        fields: ['licenseNumber', 'licenseExpiry'],
        requiredFields: ['licenseNumber', 'licenseExpiry'],
        docs: [
            { type: 'driving_license', label: 'Licence (front)', required: true },
            { type: 'driving_license_back', label: 'Licence (back)', required: false },
        ],
    },
    {
        key: 'bluebook',
        label: 'Blue book & insurance',
        fields: [],
        docs: [
            { type: 'bluebook', label: 'Blue book', required: true },
            { type: 'insurance', label: 'Insurance', required: false },
        ],
    },
    {
        key: 'photos',
        label: 'Vehicle photos',
        fields: [],
        docs: [
            { type: 'vehicle_front', label: 'Front', required: true },
            { type: 'vehicle_back', label: 'Back', required: true },
            { type: 'vehicle_left', label: 'Left side', required: true },
            { type: 'vehicle_right', label: 'Right side', required: true },
        ],
    },
    {
        key: 'identity',
        label: 'ID & police report',
        fields: [],
        docs: [
            { type: 'citizenship', label: 'Citizenship', required: true },
            { type: 'police_clearance', label: 'Police clearance', required: true },
        ],
    },
];

export const SECTION_KEYS = SECTIONS.map((s) => s.key);

export function sectionOf(key) {
    return SECTIONS.find((s) => s.key === key) || null;
}

// Which section a document type belongs to.
export function sectionForDoc(type) {
    return SECTIONS.find((s) => s.docs.some((d) => d.type === type))?.key || null;
}

const filled = (v) => v !== null && v !== undefined && String(v).trim() !== '';

// Full picture for the app and the admin: one entry per section with its
// status: missing (something required not sent) / pending (waiting for
// review) / approved / rejected (with reason).
export function sectionsFor(driver, documents = []) {
    const byType = Object.fromEntries(documents.map((d) => [d.type, d]));
    const review = driver?.verification || {};
    return SECTIONS.map((s) => {
        const r = review[s.key] || {};
        const docs = s.docs.map((d) => {
            const doc = byType[d.type];
            return {
                ...d,
                doc: doc ? {
                    _id: doc._id, fileUrl: doc.fileUrl, mimeType: doc.mimeType, status: doc.status,
                    rejectionReason: doc.rejectionReason, updatedAt: doc.updatedAt,
                } : null,
            };
        });
        const fields = Object.fromEntries(s.fields.map((f) => [f, driver?.[f] ?? null]));
        const missingFields = (s.requiredFields || []).filter((f) => !filled(driver?.[f]));
        const missingDocs = docs.filter((d) => d.required && !d.doc).map((d) => d.label);
        const missing = [...missingFields, ...missingDocs];
        let status = r.status || 'pending';
        if (status !== 'rejected' && missing.length) status = 'missing';
        return {
            key: s.key,
            label: s.label,
            status,
            reason: status === 'rejected' ? r.reason || null : null,
            reviewedAt: r.at || null,
            missing,
            fields,
            docs,
        };
    });
}

export function summary(sections) {
    const count = (st) => sections.filter((s) => s.status === st).length;
    return {
        approved: count('approved'),
        pending: count('pending'),
        rejected: count('rejected'),
        missing: count('missing'),
        total: sections.length,
        allApproved: sections.every((s) => s.status === 'approved'),
    };
}

// The driver changed something in these sections: send them back for review.
export function resubmit(driver, keys) {
    if (!driver.verification) driver.verification = {};
    for (const k of keys) {
        if (!k) continue;
        driver.verification[k] = { status: 'pending', reason: null, at: null, by: null, submittedAt: new Date() };
    }
    driver.markModified('verification');
}

// Which sections a details update touches, by changed field.
export function sectionsForFields(changed) {
    return SECTIONS.filter((s) => s.fields.some((f) => changed.includes(f))).map((s) => s.key);
}
