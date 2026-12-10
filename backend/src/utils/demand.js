// Demand zones: where ride requests outnumber free drivers, fares go up
// (up to 2x). Pure maths on points; the controller supplies the data.
export const DEMAND = {
    cellDeg: 0.01,     // grid cell ~1.1 km
    stepPerExtra: 0.25, // +0.25x for each request more than drivers
    max: 2,
};

const cellOf = (lat, lng, size) => `${Math.floor(lat / size)}:${Math.floor(lng / size)}`;

// requests / drivers: [{lat, lng}] -> zones [{ id, lat, lng, radiusM, requests, drivers, multiplier }]
// Only cells with at least one request are returned; multiplier 1 = normal.
export function demandZones(requests = [], drivers = [], opts = DEMAND) {
    const size = opts.cellDeg;
    const cells = new Map();
    for (const r of requests) {
        const k = cellOf(r.lat, r.lng, size);
        const c = cells.get(k) || { requests: 0, drivers: 0, latSum: 0, lngSum: 0 };
        c.requests += 1; c.latSum += r.lat; c.lngSum += r.lng;
        cells.set(k, c);
    }
    for (const d of drivers) {
        const c = cells.get(cellOf(d.lat, d.lng, size));
        if (c) c.drivers += 1;
    }
    return [...cells.entries()].map(([id, c]) => {
        const extra = Math.max(0, c.requests - c.drivers);
        const multiplier = Math.min(opts.max, Math.round((1 + extra * opts.stepPerExtra) * 100) / 100);
        const [i, j] = id.split(':').map(Number);
        return {
            id,
            // centre of the cell, so circles sit on a tidy grid
            lat: (i + 0.5) * size,
            lng: (j + 0.5) * size,
            radiusM: Math.round(size * 111000 * 0.55),
            requests: c.requests,
            drivers: c.drivers,
            multiplier,
        };
    });
}

export function surgeAt(zones = [], point, opts = DEMAND) {
    if (!point) return 1;
    const id = cellOf(point.lat, point.lng, opts.cellDeg);
    return zones.find((z) => z.id === id)?.multiplier || 1;
}
