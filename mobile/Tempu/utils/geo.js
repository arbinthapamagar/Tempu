// Small geo helpers shared by the driver trip watch and navigation links.

const EARTH_RADIUS_M = 6371000;
const rad = (d) => (d * Math.PI) / 180;

// Straight-line distance in metres between two { lat, lng } points.
export function metersBetween(a, b) {
  if (!a || !b) return Infinity;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

// Trip pickup/dropoff store GeoJSON coordinates as [lng, lat].
export function toLatLng(place) {
  const c = place?.location?.coordinates;
  if (!Array.isArray(c) || c.length !== 2) return null;
  const [lng, lat] = c.map(Number);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return { lat, lng };
}
