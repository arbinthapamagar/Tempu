import { Zap, CloudRain, Clock, Ruler, BatteryCharging, Coins, Moon, TrendingUp } from '@/components/ui/icons'
import { Card, Slider, Toggle, Field } from './Slider'
import { VEHICLE_KEYS, VEHICLE_META, getActiveSlot, currentHour, nightOf, demandOf, maxCombinedOf, premiumActive } from '../../utils/fareCalc'

// "Ends in" choices for the rain boost. 'today' = midnight Nepal time.
const BOOST_ENDS = [
  { key: '1h', label: '1 hour' },
  { key: '3h', label: '3 hours' },
  { key: '6h', label: '6 hours' },
  { key: 'today', label: 'End of today' },
  { key: 'off', label: 'Until I turn it off' },
]

function boostUntil(key, now = new Date()) {
  const h = { '1h': 1, '3h': 3, '6h': 6 }[key]
  if (h) return new Date(now.getTime() + h * 3600000).toISOString()
  if (key === 'today') {
    // next midnight in Nepal (UTC+5:45)
    const npt = new Date(now.getTime() + 345 * 60000)
    const mid = Date.UTC(npt.getUTCFullYear(), npt.getUTCMonth(), npt.getUTCDate() + 1)
    return new Date(mid - 345 * 60000).toISOString()
  }
  return null
}

function fmtWhen(iso) {
  return new Date(iso).toLocaleString('en-GB', { timeZone: 'Asia/Kathmandu', weekday: 'short', hour: '2-digit', minute: '2-digit' })
}

const pad = (h) => `${String(h).padStart(2, '0')}:00`

const PREMIUM_LABELS = ['Normal', 'Light Rain', 'Heavy Rain', 'Peak Hour', 'Festival', 'Strike', 'Bandh']

export function AdminControls({ config, setConfig, activeSlotIndex, setActiveSlotIndex }) {
  const patch = (p) => setConfig((c) => ({ ...c, ...p }))
  const patchPremium = (p) => setConfig((c) => ({ ...c, premium: { ...c.premium, ...p } }))
  const night = nightOf(config)
  const demand = demandOf(config)
  const patchNight = (p) => setConfig((c) => ({ ...c, night: { ...nightOf(c), ...p } }))
  const patchDemand = (p) => setConfig((c) => ({ ...c, demand: { ...demandOf(c), ...p } }))
  const patchLD = (p) => setConfig((c) => ({ ...c, longDistanceDiscount: { ...c.longDistanceDiscount, ...p } }))
  const patchDriverFee = (p) => setConfig((c) => ({ ...c, driverFee: { ...c.driverFee, ...p } }))
  const patchSlot = (i, p) => setConfig((c) => ({ ...c, timeSlots: c.timeSlots.map((s, idx) => (idx === i ? { ...s, ...p } : s)) }))
  const patchVehicle = (k, p) => setConfig((c) => ({ ...c, vehicles: { ...c.vehicles, [k]: { ...c.vehicles[k], ...p } } }))

  const useCurrentTime = () => {
    const slot = getActiveSlot(config.timeSlots, currentHour())
    const idx = config.timeSlots.findIndex((s) => s === slot)
    if (idx >= 0) setActiveSlotIndex(idx)
  }

  const df = config.driverFee || {}

  return (
    <div className="space-y-3">
      {/* Global controls */}
      <Card title="Global Controls" icon={Zap}>
        <div className="space-y-3">
          <Slider label="Electricity cost" value={config.electricityCost} min={5} max={50} step={0.5}
            onChange={(v) => patch({ electricityCost: v })} suffix=" Rs/kWh" hint="NEA rate, default 17" />
          <Slider label="VAT" value={config.vatPercent} min={0} max={30} step={1}
            onChange={(v) => patch({ vatPercent: v })} suffix="%" />
          <Slider label="Platform commission" value={config.commissionPercent} min={0} max={30} step={1}
            onChange={(v) => patch({ commissionPercent: v })} suffix="%" />
          <Slider label="Driver profit margin" value={config.profitMarginPercent} min={0} max={50} step={1}
            onChange={(v) => patch({ profitMarginPercent: v })} suffix="%" />
          <Slider label="Fair price per km" value={config.fairPerKm ?? 10} min={1} max={60} step={1}
            onChange={(v) => patch({ fairPerKm: v })} suffix=" Rs/km"
            hint="Every ride: this × road km A→B, then night / rain / busy-area extras. Riders can offer more, not less." />
          <Slider label="Minimum per km (cost formula only)" value={config.minPerKm ?? 15} min={0} max={60} step={1}
            onChange={(v) => patch({ minPerKm: v })} suffix=" Rs/km" hint="Used only when pricing runs on the cost formula. Default 15" />
        </div>
      </Card>

      {/* Tempu fee: % of each fare, taken from the driver's top-up */}
      <Card title="Driver Fee & Top-up" icon={Coins}>
        <p className="text-xs text-gray-500 mb-3">
          Taken from the driver's top-up on each completed ride. Drivers need the minimum top-up to go online, and enough for the fee to bid.
        </p>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Tempu fee (% of fare)" value={df.percent ?? 5} onChange={(v) => patchDriverFee({ percent: v })} min={0} step={0.5} />
          <Field label="Minimum top-up to go online (Rs)" value={df.minBalance ?? 50} onChange={(v) => patchDriverFee({ minBalance: v })} min={0} />
        </div>
        <p className="text-[11px] text-gray-400 mt-2">
          0-30% (0 falls back to the old flat per-ride amounts). Example: Rs 150 fare at {df.percent ?? 5}% = Rs {((150 * (Number(df.percent ?? 5) || 0)) / 100).toFixed(2)} fee.
        </p>
      </Card>

      {/* Weather / event premium */}
      <Card title="Weather / Event Premium" icon={CloudRain}>
        <div className="space-y-3">
          <BoostStatus premium={config.premium} />
          <div className="rounded-lg border border-blue-100 bg-blue-50/40 p-3 space-y-2">
            <p className="text-sm font-semibold text-gray-800">Rain boost</p>
            <div className="flex flex-wrap gap-1.5">
              {[1.2, 1.3, 1.5].map((m) => (
                <button key={m} onClick={() => patchPremium({ multiplier: m, label: config.premium?.label && config.premium.label !== 'Normal' ? config.premium.label : 'Light Rain', applyToAllCities: true })}
                  className={`text-xs px-2.5 py-1 rounded-full border ${Number(config.premium?.multiplier) === m ? 'bg-blue-600 text-white border-blue-600' : 'border-gray-200 text-gray-600 hover:border-blue-300'}`}>
                  ×{m}
                </button>
              ))}
            </div>
            <div>
              <p className="text-xs text-gray-500 mb-1">Ends in</p>
              <div className="flex flex-wrap gap-1.5">
                {BOOST_ENDS.map((o) => (
                  <button key={o.key} onClick={() => patchPremium({ until: boostUntil(o.key) })}
                    className="text-xs px-2.5 py-1 rounded-full border border-gray-200 text-gray-600 hover:border-blue-300">
                    {o.label}
                  </button>
                ))}
              </div>
            </div>
            <button onClick={() => patchPremium({ multiplier: 1, label: 'Normal', until: null })}
              className="text-xs font-medium px-2.5 py-1 rounded-lg border border-gray-200 text-gray-600 hover:bg-gray-50">
              Turn boost off
            </button>
            <p className="text-xs text-gray-400">Press Save to apply.</p>
          </div>
          <Slider label="Premium multiplier" value={config.premium?.multiplier} min={1} max={3} step={0.1}
            onChange={(v) => patchPremium({ multiplier: v })} format={(v) => v.toFixed(1)} suffix="×" />
          <div className="flex flex-wrap gap-1.5">
            {PREMIUM_LABELS.map((l) => (
              <button key={l} onClick={() => patchPremium({ label: l })}
                className={`text-xs px-2.5 py-1 rounded-full border ${config.premium?.label === l ? 'bg-orange-600 text-white border-orange-600' : 'border-gray-200 text-gray-600 hover:border-orange-300'}`}>
                {l}
              </button>
            ))}
          </div>
          <Toggle label="Apply premium to all cities at once"
            checked={!!config.premium?.applyToAllCities}
            onChange={(v) => patchPremium({ applyToAllCities: v })} />
        </div>
      </Card>

      {/* Night rate (automatic, Nepal time) */}
      <Card title="Night Rate" icon={Moon}>
        <div className="space-y-3">
          <Toggle label="Raise fares at night automatically" checked={night.enabled}
            hint={`${pad(night.startHour)} to ${pad(night.endHour)} Nepal time. Replaces the time slot during these hours.`}
            onChange={(v) => patchNight({ enabled: v })} />
          {night.enabled && (
            <>
              <div className="flex items-center gap-2">
                <Field type="number" min={0} value={night.startHour} onChange={(v) => patchNight({ startHour: v })} className="w-16" />
                <span className="text-xs text-gray-400">to</span>
                <Field type="number" min={0} value={night.endHour} onChange={(v) => patchNight({ endHour: v })} className="w-16" />
                <span className="text-xs text-gray-400">hrs (0-23)</span>
              </div>
              <Slider label="Night multiplier" value={night.multiplier} min={1} max={3} step={0.1}
                onChange={(v) => patchNight({ multiplier: v })} format={(v) => v.toFixed(1)} suffix="×" />
            </>
          )}
        </div>
      </Card>

      {/* Demand zone tiers */}
      <Card title="Demand Zones" icon={TrendingUp}>
        <p className="text-xs text-gray-500 mb-3">
          Applied automatically where ride requests outnumber free drivers nearby (about 1 km area).
        </p>
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Busy: extra requests ≥" value={demand.busyExtra} onChange={(v) => patchDemand({ busyExtra: v })} min={1} />
            <Field label="Very busy: extra requests ≥" value={demand.massiveExtra} onChange={(v) => patchDemand({ massiveExtra: v })} min={1} />
          </div>
          <Slider label="Busy area multiplier" value={demand.busyMultiplier} min={1} max={3} step={0.1}
            onChange={(v) => patchDemand({ busyMultiplier: v })} format={(v) => v.toFixed(1)} suffix="×" />
          <Slider label="Very busy area multiplier" value={demand.massiveMultiplier} min={1} max={3} step={0.1}
            onChange={(v) => patchDemand({ massiveMultiplier: v })} format={(v) => v.toFixed(1)} suffix="×" />
          <Slider label="Combined cap (night × weather × demand)" value={maxCombinedOf(config)} min={1} max={3} step={0.1}
            onChange={(v) => patch({ maxCombinedMultiplier: v })} format={(v) => v.toFixed(1)} suffix="×"
            hint="Fares never go above this many times the normal per-km rate." />
        </div>
      </Card>

      {/* Time-based slots */}
      <Card title="Time-Based Pricing Slots" icon={Clock}
        right={<button onClick={useCurrentTime} className="text-xs font-medium px-2.5 py-1 rounded-lg bg-orange-50 text-orange-700 border border-orange-200 hover:bg-orange-100">Use current time</button>}>
        <div className="space-y-3">
          {config.timeSlots?.map((s, i) => (
            <div key={i} className={`rounded-lg border p-3 ${i === activeSlotIndex ? 'border-orange-400' : 'border-gray-100'}`}>
              <div className="flex items-center gap-2 mb-2">
                <input value={s.name} onChange={(e) => patchSlot(i, { name: e.target.value })}
                  className="flex-1 text-sm font-medium text-gray-800 bg-transparent border-b border-transparent hover:border-gray-200 focus:border-orange-400 focus:outline-none" />
                <button onClick={() => setActiveSlotIndex(i)}
                  className={`text-xs px-2 py-0.5 rounded-full ${i === activeSlotIndex ? 'bg-orange-600 text-white' : 'bg-gray-100 text-gray-500 hover:bg-gray-200'}`}>
                  {i === activeSlotIndex ? 'Active' : 'Set active'}
                </button>
              </div>
              <div className="flex items-center gap-2 mb-2">
                <Field type="number" min={0} value={s.startHour} onChange={(v) => patchSlot(i, { startHour: v })} className="w-16" />
                <span className="text-xs text-gray-400">to</span>
                <Field type="number" min={0} value={s.endHour} onChange={(v) => patchSlot(i, { endHour: v })} className="w-16" />
                <span className="text-xs text-gray-400">hrs</span>
              </div>
              <Slider value={s.multiplier} min={0.8} max={2.0} step={0.1}
                onChange={(v) => patchSlot(i, { multiplier: v })} format={(v) => v.toFixed(1)} suffix="×" />
            </div>
          ))}
        </div>
      </Card>

      {/* Long distance discount */}
      <Card title="Long-Distance Discount" icon={Ruler}>
        <div className="space-y-3">
          <Toggle label="Enable long-distance discount"
            checked={!!config.longDistanceDiscount?.enabled}
            onChange={(v) => patchLD({ enabled: v })} />
          {config.longDistanceDiscount?.enabled && (
            <>
              <Slider label="Discount" value={config.longDistanceDiscount?.percent} min={0} max={50} step={1}
                onChange={(v) => patchLD({ percent: v })} suffix="%" />
              <Slider label="Applies over" value={config.longDistanceDiscount?.thresholdKm} min={1} max={50} step={1}
                onChange={(v) => patchLD({ thresholdKm: v })} suffix=" km" />
            </>
          )}
        </div>
      </Card>

      {/* Per-vehicle EV defaults */}
      <Card title="Per-Vehicle Global Defaults (EV)" icon={BatteryCharging}>
        <div className="space-y-3">
          {VEHICLE_KEYS.map((k) => (
            <div key={k} className="rounded-lg border border-gray-100 p-3">
              <p className="text-sm font-semibold text-gray-800 mb-3">{VEHICLE_META[k].label}</p>
              <div className="space-y-3">
                <Slider label="Efficiency" value={config.vehicles?.[k]?.efficiency} min={1} max={50} step={1}
                  onChange={(v) => patchVehicle(k, { efficiency: v })} suffix=" km/kWh" />
                <Slider label="Maintenance / km" value={config.vehicles?.[k]?.maintenancePerKm} min={0} max={20} step={0.5}
                  onChange={(v) => patchVehicle(k, { maintenancePerKm: v })} suffix=" Rs" />
                <Slider label="Base fare" value={config.vehicles?.[k]?.baseFare} min={0} max={300} step={5}
                  onChange={(v) => patchVehicle(k, { baseFare: v })} suffix=" Rs" />
              </div>
            </div>
          ))}
        </div>
      </Card>
    </div>
  )
}

// Shows whether the rain/event boost is live and when it ends.
export function BoostStatus({ premium }) {
  const m = Number(premium?.multiplier) || 1
  const on = m > 1 && premium?.applyToAllCities
  const live = on && premiumActive({ premium })
  if (!on) {
    return <p className="text-xs text-gray-500 rounded-lg bg-gray-50 px-3 py-2">No weather boost is on.</p>
  }
  if (!live) {
    return (
      <p className="text-xs text-gray-500 rounded-lg bg-gray-50 px-3 py-2">
        {premium.label || 'Boost'} ×{m} ended at {fmtWhen(premium.until)}.
      </p>
    )
  }
  return (
    <p className="text-xs font-medium text-blue-800 rounded-lg bg-blue-50 border border-blue-200 px-3 py-2">
      Live: {premium.label || 'Boost'} ×{m} on all fares, {premium.until ? `ends ${fmtWhen(premium.until)} (Nepal time)` : 'until turned off'}.
    </p>
  )
}
