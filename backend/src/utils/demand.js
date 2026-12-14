// Demand zones: where ride requests outnumber free drivers, fares go up in
// tiers (busy / massive). Pure maths on points; the caller supplies the data
// and the tier settings (pricing.demand).
export const DEMAND = {
    cellDeg: 0.01,         // grid cell ~1.1 km
    busyExtra: 2,          // requests over free drivers
    busyMultiplier: 1.5,
    massiveExtra: 5,
    massiveMultiplier: 2,
};

// extra = requests minus free drivers in the cell.
export function demandTier(extra, opts = DEMAND) {
    const o = { ...DEMAND, ...opts };
    if (extra >= o.massiveExtra) return { tier: 'massive', multiplier: o.massiveMultiplier };
    if (extra >= o.busyExtra) return { tier: 'busy', multiplier: o.busyMultiplier };
    return { tier: 'normal', multiplier: 1 };
}

const cellOf = (lat, lng, size) => `${Math.floor(lat / size)}:${Math.floor(lng / size)}`;

// requests / drivers: [{lat, lng}] -> zones [{ id, lat, lng, radiusM, requests, drivers, multiplier }]
// Only cells with at least one request are returned; multiplier 1 = normal.
// opts: { cellDeg, busyExtra, busyMultiplier, massiveExtra, massiveMultiplier }
export function demandZones(requests = [], drivers = [], opts = DEMAND) {
    const o = { ...DEMAND, ...opts };
    const size = o.cellDeg;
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
        const { tier, multiplier } = demandTier(extra, o);
        const [i, j] = id.split(':').map(Number);
        return {
            id,
            // centre of the cell, so circles sit on a tidy grid
            lat: (i + 0.5) * size,
            lng: (j + 0.5) * size,
            radiusM: Math.round(size * 111000 * 0.55),
            requests: c.requests,
            drivers: c.drivers,
            extra,
            tier,
            multiplier,
        };
    });
}

export function surgeAt(zones = [], point, opts = DEMAND) {
    if (!point) return 1;
    const id = cellOf(point.lat, point.lng, opts.cellDeg ?? DEMAND.cellDeg);
    return zones.find((z) => z.id === id)?.multiplier || 1;
}
