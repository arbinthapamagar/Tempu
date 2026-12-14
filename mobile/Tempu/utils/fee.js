// Tempu's fee on a fare and what the driver keeps. Same maths as the
// server (backend/src/utils/rideFee.js): percent of the fare, 2 decimals.

export const DEFAULT_FEE_PERCENT = 5;
export const DEFAULT_MIN_TOPUP = 50;

const round2 = (n) => Math.round(Number(n) * 100) / 100;

export function feePct(info) {
  const p = Number(info?.feePercent);
  return Number.isFinite(p) && p >= 0 ? p : DEFAULT_FEE_PERCENT;
}

export function tempuFee(price, pct = DEFAULT_FEE_PERCENT) {
  return round2(((Number(price) || 0) * pct) / 100);
}

export function youKeep(price, pct = DEFAULT_FEE_PERCENT) {
  return round2((Number(price) || 0) - tempuFee(price, pct));
}

// "Rs 150" or "Rs 7.50"
export function rs(n) {
  const v = round2(n);
  const s = Number.isInteger(v) ? Math.abs(v).toLocaleString() : Math.abs(v).toFixed(2);
  return `${v < 0 ? '-' : ''}Rs ${s}`;
}

// "Rs 28/km", or with one decimal under Rs 10.
export function rsPerKm(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return '';
  return `Rs ${v < 10 ? v.toFixed(1) : Math.round(v)}/km`;
}
