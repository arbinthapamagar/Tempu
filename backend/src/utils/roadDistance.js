// Road distance A -> B for fares (Google when switched on, else OSRM).
// Cached for 10 minutes so the quote and the trip request use the same km.
// If routing is down, straight line x 1.3 (a typical Kathmandu road factor).
import { metresBetween } from '../config/dispatch.js';
import { getMapSettings, distanceRouting } from '../models/mapSettings.model.js';
import { osrmDirections, googleDirections } from '../controller/geo.controller.js';

export const ROAD_FACTOR = 1.3;
const TTL_MS = 10 * 60 * 1000;
const cache = new Map();
const key = (a, b) => [...a, ...b].map((n) => Number(n).toFixed(4)).join(',');

function withTimeout(p, ms) {
    return Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);
}

// a, b: [lng, lat]. Returns { km, straightKm, source: 'road'|'estimate' }.
export async function roadKm(a, b) {
    const straightKm = metresBetween(a, b) / 1000;
    const k = key(a, b);
    const hit = cache.get(k);
    if (hit && Date.now() - hit.at < TTL_MS) return hit.value;
    let value;
    try {
        if (process.env.NODE_ENV === 'test' || process.env.ROAD_DISTANCE === 'off') throw new Error('off');
        const from = { lat: a[1], lng: a[0] };
        const to = { lat: b[1], lng: b[0] };
        // Admin > Map settings > Distance: OSRM (public or own server) or Google.
        const routing = distanceRouting(await getMapSettings());
        let r;
        if (routing.provider === 'google') {
            try { r = await withTimeout(googleDirections(from, to, routing.key), 5000); } catch { r = null; }
        }
        if (!r) r = await withTimeout(osrmDirections(from, to, routing.osrmBase), 5000);
        const km = (Number(r?.distanceMeters) || 0) / 1000;
        // Ignore nonsense (no route, or far shorter than the straight line).
        if (!km || km < straightKm * 0.9) throw new Error('bad route');
        value = { km: Math.round(km * 100) / 100, straightKm: Math.round(straightKm * 100) / 100, source: 'road' };
    } catch {
        value = { km: Math.round(straightKm * ROAD_FACTOR * 100) / 100, straightKm: Math.round(straightKm * 100) / 100, source: 'estimate' };
    }
    cache.set(k, { at: Date.now(), value });
    if (cache.size > 2000) cache.delete(cache.keys().next().value);
    return value;
}
