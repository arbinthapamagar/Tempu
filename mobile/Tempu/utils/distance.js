// Distance and price-per-km labels shared by the rider and driver screens.

// "850 m" under 1 km, else "4.2 km".
export function kmLabel(km) {
  const n = Number(km);
  if (!Number.isFinite(n) || n < 0) return '';
  if (n < 1) return `${Math.round(n * 1000)} m`;
  return `${n < 10 ? n.toFixed(1) : Math.round(n)} km`;
}

// Rs per km for a price over a trip. Short trips bill as at least 1 km,
// same as the fare calculation on the server.
export function perKm(price, km) {
  const p = Number(price);
  const d = Math.max(Number(km) || 0, 1);
  if (!p || !Number(km)) return null;
  return Math.round(p / d);
}

export function perKmLabel(price, km) {
  const r = perKm(price, km);
  return r == null ? '' : `Rs ${r}/km`;
}
