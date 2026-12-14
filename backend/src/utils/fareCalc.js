// Server-side standard-fare calculation from the pricing config. Mirrors the
// admin simulator formula (web/frontend/src/utils/fareCalc.js) so the fare the
// rider is shown and the bid floor the server enforces stay consistent.

// Every ride bills for at least this distance (keep in sync with the frontend
// MIN_BILLABLE_KM so the rider quote and the enforced bid floor match).
export const MIN_BILLABLE_KM = 1;

// Default floor for the per-km rate when the config doesn't set one (Rs/km).
export const DEFAULT_MIN_PER_KM = 15;

// Tempu is an in-city service. Anything further apart than this is a wrong
// pickup (e.g. a browser location guess), not a real ride.
export const MAX_TRIP_KM = 100;

// Fair price (default): Rs per km x road km A -> B, times the night / rain /
// busy-area multipliers. The passenger's offer can't go below it.
// fareMode 'cost' keeps the older cost-based formula below.
export const DEFAULT_FAIR_PER_KM = 10;
export const FAIR_VEHICLES = ['tuktuk', 'tuktuk_delivery', 'scooter', 'bike', 'comfort'];

export function fairPerKmOf(config, vehicleType) {
  const own = Number(config?.vehicles?.[vehicleType]?.fairPerKm);
  if (Number.isFinite(own) && own > 0) return own;
  const v = Number(config?.fairPerKm);
  return Number.isFinite(v) && v > 0 ? v : DEFAULT_FAIR_PER_KM;
}

export function computeFairFare(config, { vehicleType, distanceKm, cityName = null, hour, surge = 1, now = new Date() }) {
  if (!FAIR_VEHICLES.includes(vehicleType)) return null;
  const dist = Math.max(Number(distanceKm) || 0, MIN_BILLABLE_KM);
  const h = hour == null ? nepalHour(now) : hour;
  const perKm = fairPerKmOf(config, vehicleType) * fareMultipliers(config, { hour: h, surge, now, cityName }).combined;
  return Math.round(perKm * dist);
}

export function minPerKmOf(config) {
  const v = Number(config?.minPerKm);
  return Number.isFinite(v) && v >= 0 ? v : DEFAULT_MIN_PER_KM;
}

export function getActiveSlot(timeSlots = [], hour) {
  return timeSlots.find((s) => {
    if (s.startHour <= s.endHour) return hour >= s.startHour && hour < s.endHour;
    return hour >= s.startHour || hour < s.endHour; // wraps past midnight
  }) || null;
}

// Defaults for settings older pricing docs may not have yet.
export const NIGHT_DEFAULTS = { enabled: true, startHour: 20, endHour: 6, multiplier: 1.3 };
export const DEMAND_DEFAULTS = { busyExtra: 2, busyMultiplier: 1.5, massiveExtra: 5, massiveMultiplier: 2 };
export const DEFAULT_MAX_COMBINED = 3;

const plain = (o) => (o && typeof o.toObject === 'function' ? o.toObject() : o) || {};
const numOr = (v, d) => (v === '' || v == null || !Number.isFinite(Number(v)) ? d : Number(v));

export function nightOf(config) {
  const n = plain(config?.night);
  return {
    enabled: n.enabled == null ? NIGHT_DEFAULTS.enabled : !!n.enabled,
    startHour: numOr(n.startHour, NIGHT_DEFAULTS.startHour),
    endHour: numOr(n.endHour, NIGHT_DEFAULTS.endHour),
    multiplier: numOr(n.multiplier, NIGHT_DEFAULTS.multiplier),
  };
}

export function demandOf(config) {
  const d = plain(config?.demand);
  return Object.fromEntries(Object.keys(DEMAND_DEFAULTS).map((k) => [k, numOr(d[k], DEMAND_DEFAULTS[k])]));
}

export function maxCombinedOf(config) {
  const v = numOr(config?.maxCombinedMultiplier, DEFAULT_MAX_COMBINED);
  return v >= 1 ? v : DEFAULT_MAX_COMBINED;
}

// Hour of the day in Nepal (UTC+5:45, no daylight saving).
export function nepalHour(now = new Date()) {
  return new Date(new Date(now).getTime() + 345 * 60000).getUTCHours();
}

export function inHours(hour, start, end) {
  if (start === end) return false;
  if (start < end) return hour >= start && hour < end;
  return hour >= start || hour < end; // wraps past midnight
}

export function isNight(config, hour) {
  const n = nightOf(config);
  return n.enabled && n.multiplier > 0 && inHours(hour, n.startHour, n.endHour);
}

// The rain/event premium only counts until `premium.until` (null = no end).
export function premiumActive(config, now = new Date()) {
  const until = config?.premium?.until;
  if (!until) return true;
  const t = new Date(until).getTime();
  return !Number.isFinite(t) || t > new Date(now).getTime();
}

// Night, weather and demand multipliers for a ride, capped together.
export function fareMultipliers(config, { hour, surge = 1, now = new Date(), cityName = null } = {}) {
  const h = hour == null ? nepalHour(now) : hour;
  const night = isNight(config, h) ? nightOf(config).multiplier : 1;

  const city = cityName ? config?.cities?.find((c) => c.name === cityName) : null;
  let weather = null;
  if (city?.premiumOverride) {
    const m = Number(city.premiumMultiplier) || 1;
    if (m !== 1) weather = { multiplier: m, label: config?.premium?.label || 'Premium' };
  } else if (config?.premium?.applyToAllCities && premiumActive(config, now)) {
    const m = Number(config.premium.multiplier) || 1;
    if (m !== 1) weather = { multiplier: m, label: config.premium.label || 'Premium' };
  }

  const s = Number(surge);
  const demand = Number.isFinite(s) && s > 1 ? s : 1;

  const raw = night * (weather?.multiplier || 1) * demand;
  const max = maxCombinedOf(config);
  const capped = raw > max;
  const combined = Math.round((capped ? max : raw) * 100) / 100;
  return { night, weather, demand, combined, capped };
}

// Returns the standard fare (Rs, rounded) or null if the vehicle isn't priced.
// hour is the Nepal hour (0-23); left out, it is worked out from `now`.
export function computeStandardFare(config, { vehicleType, distanceKm, cityName = null, hour, surge = 1, now = new Date() }) {
  if ((config?.fareMode || 'fair') !== 'cost') return computeFairFare(config, { vehicleType, distanceKm, cityName, hour, surge, now });
  const v = config?.vehicles?.[vehicleType];
  if (!v) return null;

  // Rides under the minimum are billed as the minimum.
  const dist = Math.max(Number(distanceKm) || 0, MIN_BILLABLE_KM);
  const h = hour == null ? nepalHour(now) : hour;
  const efficiency = Number(v.efficiency) || 1;

  const elecPerKm = (Number(config.electricityCost) || 0) / efficiency;
  const baseCostPerKm = elecPerKm + (Number(v.maintenancePerKm) || 0);
  const subtotalPerKm = baseCostPerKm * (1 + (Number(config.profitMarginPercent) || 0) / 100);
  let perKm = subtotalPerKm * (1 + (Number(config.commissionPercent) || 0) / 100);

  const city = cityName ? config.cities?.find((c) => c.name === cityName) : null;
  perKm *= Number(city?.zoneMultiplier) || 1;

  // Night rate replaces the time slot, so night isn't charged twice.
  if (!isNight(config, h)) {
    const slot = getActiveSlot(config.timeSlots, h);
    perKm *= slot ? (Number(slot.multiplier) || 1) : 1;
  }

  const ld = config.longDistanceDiscount || {};
  if (ld.enabled && dist > (Number(ld.thresholdKm) || 0)) {
    perKm *= 1 - (Number(ld.percent) || 0) / 100;
  }

  // Never below the fair minimum per km.
  perKm = Math.max(perKm, minPerKmOf(config));

  // Night x weather x demand, on top of the floor (capped together).
  perKm *= fareMultipliers(config, { hour: h, surge, now, cityName }).combined;

  let baseFare = Number(v.baseFare) || 0;
  const ov = city?.vehicleOverrides?.[vehicleType];
  if (ov?.override) baseFare = Number(ov.baseFare) || 0;

  const subtotalFare = baseFare + perKm * dist;
  const vat = subtotalFare * ((Number(config.vatPercent) || 0) / 100);
  return Math.round(subtotalFare + vat);
}
