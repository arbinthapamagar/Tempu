// Tempu's fee on each ride, taken from the driver's prepaid top-up balance.
//
// Normal rule: a percent of the AGREED fare (trip.finalPrice), set by the
// admin as Pricing.driverFee.percent (default 5%), rounded to 2 decimals.
//
// If the percent is set to 0 the old flat per-ride amounts are used instead:
//   First 1-10 rides:   fare < 80 -> Rs 5    fare >= 80 -> Rs 10
//   Ride 11 onwards:    fare < 80 -> Rs 3    fare >= 80 -> Rs 6
// `rideNumber` is 1-based and includes the ride being charged.
export const RIDE_FEE_DEFAULTS = {
    threshold: 80,
    introRides: 10,
    introBelow: 5,
    introAbove: 10,
    laterBelow: 3,
    laterAbove: 6,
    percent: 5,
    minBalance: 50,
};

const round2 = (n) => Math.round(Number(n) * 100) / 100;

// Fills in missing fields (older DB docs have no percent / minBalance).
function settings(cfg) {
    const c = { ...RIDE_FEE_DEFAULTS };
    for (const [k, v] of Object.entries(cfg || {})) {
        if (v != null && v !== '' && Number.isFinite(Number(v))) c[k] = Number(v);
    }
    return c;
}

export function feePercent(cfg) {
    return Math.max(0, settings(cfg).percent);
}

// Top-up a driver needs to go online.
export function minTopup(cfg) {
    return Math.max(0, settings(cfg).minBalance);
}

export function computeRideFee(agreedPrice, rideNumber, cfg = {}) {
    const c = settings(cfg);
    const price = Number(agreedPrice) || 0;
    if (c.percent > 0) return round2((price * c.percent) / 100);
    const below = price < c.threshold;
    if (Number(rideNumber) > c.introRides) return below ? c.laterBelow : c.laterAbove;
    return below ? c.introBelow : c.introAbove;
}

// Transaction note for the fee row.
export function rideFeeNote(agreedPrice, rideNumber, cfg = {}) {
    const pct = feePercent(cfg);
    if (pct > 0) return `Tempu fee ${pct}% of NPR ${agreedPrice}`;
    return `Per-ride fee (ride #${rideNumber}, fare NPR ${agreedPrice})`;
}

// What the driver keeps after the fee.
export function driverNet(agreedPrice, fee) {
    return round2((Number(agreedPrice) || 0) - (Number(fee) || 0));
}

// Rs per km over the km driven; null when km is unknown.
export function netPerKm(net, km) {
    const d = Number(km);
    if (!(d > 0)) return null;
    return round2(Number(net) / d);
}

// Why a driver can't go online / bid, or null if they can.
export function topupBlockReason(balance, needed, cfg = {}, action = 'online') {
    const bal = Number(balance) || 0;
    if (bal >= needed) return null;
    const pct = feePercent(cfg);
    const cut = pct > 0 ? `Tempu takes ${pct}% of each fare from your top-up.` : 'Tempu takes a small fee per ride from your top-up.';
    if (action === 'bid') {
        return `Top up to bid. This fare needs Rs ${needed} in your top-up and you have Rs ${round2(bal)}. ${cut}`;
    }
    return `Top up to go online: you need at least Rs ${needed} in your top-up and have Rs ${round2(bal)}. ${cut}`;
}
