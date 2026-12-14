// Pure EV fare-calculation helpers. No React, no side effects - so the admin
// simulator, the "compare vehicles" view and analytics all share one formula.

export const VEHICLE_META = {
  tuktuk: { label: 'Rickshaw', short: 'Rickshaw' },
  scooter: { label: 'Scooter', short: 'Scooter' },
  bike: { label: 'Bike', short: 'Bike' },
  comfort: { label: 'Comfort', short: 'Comfort' },
}
export const VEHICLE_KEYS = ['tuktuk', 'scooter', 'bike', 'comfort']

const AVG_SPEED_KMH = 20
const PETROL_CO2_PER_KM = 0.12 // kg CO2 per km for an equivalent petrol vehicle

// Returns the time slot active at `hour` (0-23). Handles slots that wrap midnight.
export function getActiveSlot(timeSlots = [], hour) {
  return timeSlots.find((s) => {
    if (s.startHour <= s.endHour) return hour >= s.startHour && hour < s.endHour
    return hour >= s.startHour || hour < s.endHour // wraps past midnight
  }) || null
}

// Hour of the day in Nepal (UTC+5:45, no daylight saving). Slots and the
// night rate are in Nepal time, whatever the admin's browser clock says.
export function nepalHour(now = new Date()) {
  return new Date(new Date(now).getTime() + 345 * 60000).getUTCHours()
}

export function currentHour() {
  return nepalHour()
}

// Defaults for settings older pricing docs may not have yet (same as server).
export const NIGHT_DEFAULTS = { enabled: true, startHour: 20, endHour: 6, multiplier: 1.3 }
export const DEMAND_DEFAULTS = { busyExtra: 2, busyMultiplier: 1.5, massiveExtra: 5, massiveMultiplier: 2 }
export const DEFAULT_MAX_COMBINED = 3

const numOr = (v, d) => (v === '' || v == null || !Number.isFinite(Number(v)) ? d : Number(v))

export function nightOf(config) {
  const n = config?.night || {}
  return {
    enabled: n.enabled == null ? NIGHT_DEFAULTS.enabled : !!n.enabled,
    startHour: numOr(n.startHour, NIGHT_DEFAULTS.startHour),
    endHour: numOr(n.endHour, NIGHT_DEFAULTS.endHour),
    multiplier: numOr(n.multiplier, NIGHT_DEFAULTS.multiplier),
  }
}

export function demandOf(config) {
  const d = config?.demand || {}
  return Object.fromEntries(Object.keys(DEMAND_DEFAULTS).map((k) => [k, numOr(d[k], DEMAND_DEFAULTS[k])]))
}

export function maxCombinedOf(config) {
  const v = numOr(config?.maxCombinedMultiplier, DEFAULT_MAX_COMBINED)
  return v >= 1 ? v : DEFAULT_MAX_COMBINED
}

export function inHours(hour, start, end) {
  if (start === end) return false
  if (start < end) return hour >= start && hour < end
  return hour >= start || hour < end
}

export function isNight(config, hour) {
  const n = nightOf(config)
  return n.enabled && n.multiplier > 0 && inHours(hour, n.startHour, n.endHour)
}

// The rain/event premium only counts until premium.until (null = no end).
export function premiumActive(config, now = new Date()) {
  const until = config?.premium?.until
  if (!until) return true
  const t = new Date(until).getTime()
  return !Number.isFinite(t) || t > new Date(now).getTime()
}

// Premium that actually applies to a given city.
export function effectivePremium(config, city, now = new Date()) {
  if (city?.premiumOverride) return { value: city.premiumMultiplier || 1, source: 'city' }
  if (config?.premium?.applyToAllCities) {
    if (!premiumActive(config, now)) return { value: 1, source: 'ended' }
    return { value: config.premium.multiplier || 1, source: 'global' }
  }
  return { value: 1, source: 'off' }
}

// Night x weather x demand for a ride, capped together (same as server).
export function fareMultipliers(config, { hour, surge = 1, now = new Date(), city = null } = {}) {
  const h = hour == null ? nepalHour(now) : hour
  const night = isNight(config, h) ? nightOf(config).multiplier : 1
  const p = effectivePremium(config, city, now)
  const weather = p.value !== 1 ? { multiplier: p.value, label: config?.premium?.label || 'Premium' } : null
  const s = Number(surge)
  const demand = Number.isFinite(s) && s > 1 ? s : 1
  const raw = night * (weather?.multiplier || 1) * demand
  const max = maxCombinedOf(config)
  const capped = raw > max
  const combined = Math.round((capped ? max : raw) * 100) / 100
  return { night, weather, demand, combined, capped, raw }
}

export function vehicleBaseFare(config, city, vehicleKey) {
  const ov = city?.vehicleOverrides?.[vehicleKey]
  if (ov?.override) return Number(ov.baseFare) || 0
  return Number(config?.vehicles?.[vehicleKey]?.baseFare) || 0
}

export function microZone(city, locationName) {
  const loc = city?.locations?.find((l) => l.name === locationName)
  return loc ? (Number(loc.microZoneMultiplier) || 1) : 1
}

export function lookupDistance(city, from, to) {
  if (!city?.distances) return null
  const d = city.distances.find(
    (x) => (x.from === from && x.to === to) || (x.from === to && x.to === from)
  )
  return d ? Number(d.km) : null
}

// The core calculation. Returns named numbers + a `rows` array for the breakdown
// card. Multipliers carry a `factor`, money rows carry `amount`.
// Every ride is billed for at least this distance. A 0.4 km hop still charges
// as 1 km so very short trips stay worth the driver's time.
export const MIN_BILLABLE_KM = 1

// Keep in sync with backend/src/utils/fareCalc.js DEFAULT_MIN_PER_KM.
export const DEFAULT_MIN_PER_KM = 15

// Fair price (default mode): Rs per km x road km, same as the server's
// computeFairFare. A vehicle's own fairPerKm wins over the global one.
export const DEFAULT_FAIR_PER_KM = 10

export function fairPerKmOf(config, vehicleKey) {
  const own = Number(config?.vehicles?.[vehicleKey]?.fairPerKm)
  if (Number.isFinite(own) && own > 0) return own
  const v = Number(config?.fairPerKm)
  return Number.isFinite(v) && v > 0 ? v : DEFAULT_FAIR_PER_KM
}

export function isFairMode(config) {
  return (config?.fareMode || 'fair') !== 'cost'
}

// hour: Nepal hour to simulate (defaults to the chosen slot's start hour).
// surge: demand-zone multiplier (1, busy or very busy).
export function computeFare({ config, city, vehicleKey, pickup, drop, distance, slot, hour, surge = 1, now = new Date() }) {
  const v = config?.vehicles?.[vehicleKey] || {}
  const efficiency = Number(v.efficiency) || 1
  const actualDist = Number(distance) || 0
  // Rides under the minimum are billed as the minimum (the rest of the maths
  // uses this billed distance so the fare and bid floor agree).
  const dist = Math.max(actualDist, MIN_BILLABLE_KM)
  const distFloored = actualDist > 0 && actualDist < MIN_BILLABLE_KM

  const elecPerKm = (Number(config.electricityCost) || 0) / efficiency
  const maintPerKm = Number(v.maintenancePerKm) || 0
  const baseCostPerKm = elecPerKm + maintPerKm

  const marginPct = Number(config.profitMarginPercent) || 0
  const profitPerKm = baseCostPerKm * (marginPct / 100)
  const subtotalPerKm = baseCostPerKm + profitPerKm

  const commissionPct = Number(config.commissionPercent) || 0
  const withCommission = subtotalPerKm * (1 + commissionPct / 100)

  const zone = Number(city?.zoneMultiplier) || 1
  const withZone = withCommission * zone

  const microPickup = microZone(city, pickup)
  const microDrop = microZone(city, drop)
  const microAvg = (microPickup + microDrop) / 2
  const withMicro = withZone * microAvg

  const h = hour != null ? hour : (slot ? Number(slot.startHour) : currentHour())
  const night = isNight(config, h)
  // Night rate replaces the time slot, so night isn't charged twice.
  const slotMult = slot && !night ? (Number(slot.multiplier) || 1) : 1
  const withTimeSlot = withMicro * slotMult

  const ld = config.longDistanceDiscount || {}
  const discountApplies = ld.enabled && dist > (Number(ld.thresholdKm) || 0)
  const discountPct = discountApplies ? (Number(ld.percent) || 0) : 0
  const afterDiscount = withTimeSlot * (1 - discountPct / 100)
  const minPerKm = Number.isFinite(Number(config.minPerKm)) && config.minPerKm !== '' && config.minPerKm != null
    ? Number(config.minPerKm) : DEFAULT_MIN_PER_KM
  // Never below the fair minimum per km (same rule as the server).
  const minApplied = afterDiscount < minPerKm
  const flooredPerKm = Math.max(afterDiscount, minPerKm)

  // Night x weather x demand on top of the floor, capped together.
  const mult = fareMultipliers(config, { hour: h, surge, now, city })
  const premium = effectivePremium(config, city, now)
  const finalPerKm = flooredPerKm * mult.combined

  const baseFare = vehicleBaseFare(config, city, vehicleKey)
  const distanceCost = finalPerKm * dist
  const subtotalFare = baseFare + distanceCost

  const vatPct = Number(config.vatPercent) || 0
  const vat = subtotalFare * (vatPct / 100)
  const finalFare = subtotalFare + vat

  const rows = [
    { label: 'Electricity cost / km', amount: elecPerKm, hint: `Rs ${num(config.electricityCost)} ÷ ${num(efficiency)} km/kWh` },
    { label: 'Maintenance / km', amount: maintPerKm },
    { label: 'Base cost / km', amount: baseCostPerKm, strong: true },
    { label: `Profit margin (${marginPct}%)`, amount: profitPerKm, factor: 1 + marginPct / 100 },
    { label: 'Subtotal / km', amount: subtotalPerKm, strong: true },
    { label: `Commission (${commissionPct}%)`, factor: 1 + commissionPct / 100, amount: withCommission },
    { label: `Zone multiplier`, factor: zone, amount: withZone },
    { label: `Micro-zone (avg pickup & drop)`, factor: microAvg, amount: withMicro },
    { label: night ? 'Time slot · replaced by night rate' : `Time slot${slot ? ` · ${slot.name}` : ''}`, factor: slotMult, amount: withTimeSlot },
  ]
  if (discountApplies) {
    rows.push({ label: `Long-distance discount (${discountPct}%)`, factor: 1 - discountPct / 100, amount: afterDiscount, discount: true })
  }
  if (minApplied) {
    rows.push({ label: `Raised to minimum (Rs ${num(minPerKm)}/km)`, amount: flooredPerKm })
  }
  if (mult.night !== 1) rows.push({ label: 'Night rate', factor: mult.night, amount: flooredPerKm * mult.night })
  if (mult.weather) {
    rows.push({ label: `Weather/event · ${mult.weather.label}${premium.source === 'city' ? ' (city)' : ''}`, factor: mult.weather.multiplier, amount: flooredPerKm * mult.night * mult.weather.multiplier })
  }
  if (mult.demand !== 1) rows.push({ label: 'Demand zone', factor: mult.demand, amount: flooredPerKm * mult.raw })
  if (mult.capped) rows.push({ label: `Capped at ×${num(mult.combined)} combined`, amount: finalPerKm })
  rows.push({ label: 'Final cost / km', amount: finalPerKm, strong: true })

  // Fair mode: fair Rs/km x combined extras x billed km, rounded (server rule).
  if (isFairMode(config)) {
    const fairPerKm = fairPerKmOf(config, vehicleKey)
    const perKm = fairPerKm * mult.combined
    const fare = Math.round(perKm * dist)
    const fairRows = [
      { label: 'Fair price / km', amount: fairPerKm, strong: true, hint: 'Pricing mode: fair price' },
    ]
    if (mult.night !== 1) fairRows.push({ label: 'Night rate', factor: mult.night, amount: fairPerKm * mult.night })
    if (mult.weather) fairRows.push({ label: `Weather/event · ${mult.weather.label}`, factor: mult.weather.multiplier, amount: fairPerKm * mult.night * mult.weather.multiplier })
    if (mult.demand !== 1) fairRows.push({ label: 'Demand zone', factor: mult.demand, amount: fairPerKm * mult.raw })
    if (mult.capped) fairRows.push({ label: `Capped at ×${num(mult.combined)} combined`, amount: perKm })
    fairRows.push({ label: 'Final price / km', amount: perKm, strong: true })
    return {
      efficiency, elecPerKm, maintPerKm, baseCostPerKm, profitPerKm, subtotalPerKm,
      withCommission, zone, withZone, microAvg, withMicro, premium, slotMult, withTimeSlot, night, multipliers: mult,
      discountPct: 0, finalPerKm: perKm, baseFare: 0, distance: dist, actualDistance: actualDist,
      billedDistance: dist, distFloored, distanceCost: fare, subtotalFare: fare,
      vatPct: 0, vat: 0, finalFare: fare, rows: fairRows, fairMode: true, fairPerKm,
    }
  }

  return {
    efficiency, elecPerKm, maintPerKm, baseCostPerKm, profitPerKm, subtotalPerKm,
    withCommission, zone, withZone, microAvg, withMicro, premium, slotMult, withTimeSlot, night, multipliers: mult,
    discountPct, finalPerKm, baseFare, distance: dist, actualDistance: actualDist,
    billedDistance: dist, distFloored, distanceCost, subtotalFare,
    vatPct, vat, finalFare, rows,
  }
}

// Splits a computed fare into who-gets-what, for the admin "driver economics"
// view. The commission is embedded in the per-km rate (not the flat base fare),
// so the driver keeps the base fare plus the distance revenue net of commission;
// their running cost is electricity + maintenance for the distance billed.
// VAT is pass-through to the government - neither driver nor platform keeps it.
export function driverEconomics(f, config) {
  const commPct = Number(config?.commissionPercent) || 0
  const commDiv = 1 + commPct / 100
  const bd = f.billedDistance

  // per km
  const riderPerKm = f.finalPerKm                 // what the rider pays per km (pre-VAT)
  const driverRevPerKm = riderPerKm / commDiv     // strip the platform commission back out
  const platformFeePerKm = riderPerKm - driverRevPerKm
  const runCostPerKm = f.baseCostPerKm            // electricity + maintenance (real, unscaled)
  const driverProfitPerKm = driverRevPerKm - runCostPerKm

  // per trip (at the billed distance)
  const distanceCharge = riderPerKm * bd          // pre-VAT distance portion
  const driverDistanceRev = driverRevPerKm * bd
  const platformFee = platformFeePerKm * bd
  const driverGross = f.baseFare + driverDistanceRev   // lands in the driver wallet
  const runningCost = runCostPerKm * bd
  const driverNetProfit = driverGross - runningCost

  return {
    commPct, billedDistance: bd,
    riderPerKm, driverRevPerKm, platformFeePerKm, runCostPerKm, driverProfitPerKm,
    distanceCharge, driverDistanceRev, platformFee,
    driverGross, runningCost, driverNetProfit,
    baseFare: f.baseFare, vat: f.vat, subtotalFare: f.subtotalFare, riderPays: f.finalFare,
  }
}

export function travelTimeMinutes(distance, speed = AVG_SPEED_KMH) {
  return (Number(distance) || 0) / speed * 60
}

export function co2SavedKg(distance) {
  return (Number(distance) || 0) * PETROL_CO2_PER_KM
}

export function chargingCost(distance, efficiency, electricityCost) {
  const eff = Number(efficiency) || 1
  return ((Number(distance) || 0) / eff) * (Number(electricityCost) || 0)
}

// Bid feedback relative to the standard fare.
export function bidFeedback(offered, standard) {
  if (!standard || !offered) return null
  const ratio = offered / standard
  if (ratio > 1.10) return { level: 'blue', label: 'Generous', driver: 'Driver likely to accept' }
  if (ratio >= 0.90) return { level: 'green', label: 'Fair', driver: 'Driver likely to accept' }
  if (ratio >= 0.75) return { level: 'amber', label: 'Borderline', driver: 'Driver may negotiate' }
  return { level: 'red', label: 'Too low', driver: 'Driver likely to reject' }
}

export function suggestedRange(standard) {
  return { low: standard * 0.85, high: standard * 1.15 }
}

export function quickBid(standard) {
  return standard * 0.90
}

function num(n) {
  return (Number(n) || 0).toLocaleString(undefined, { maximumFractionDigits: 2 })
}

export function rs(n) {
  return `Rs ${(Number(n) || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}
