import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Button } from '../../components/ui/Button'
import { subscriptionsApi } from '../../api/subscriptions.api'
import { driversApi } from '../../api/drivers.api'
import toast from 'react-hot-toast'

// "busy then" for the old boolean, or the clash text from the API.
function clashText(clash) {
  if (!clash) return ''
  return typeof clash === 'string' ? ` · busy: ${clash}` : ' · busy then'
}

// Pick a cover driver for one plan on one day: standby first, then route matches, then any approved Tempu driver.
export function CoverPicker({ planId, date, excludeDriverId, onDone, onCancel }) {
  const qc = useQueryClient()
  const [driverId, setDriverId] = useState('')

  const { data, isLoading: matchesLoading } = useQuery({
    queryKey: ['subscription-matches', planId, date],
    queryFn: () => subscriptionsApi.getDriverMatches(planId, date),
  })
  // Matches leave out drivers who are full or off-route, which is often who
  // is left when no backup is free, so also offer any approved Tempu driver.
  const { data: allDrivers, isLoading: driversLoading } = useQuery({
    queryKey: ['subscription-driver-search'],
    queryFn: () => driversApi.list({ status: 'approved', vehicleType: 'tuktuk', limit: 100 }),
  })
  const isLoading = matchesLoading || driversLoading
  const offId = excludeDriverId ? String(excludeDriverId) : null
  const matched = (data?.data?.matches || []).filter((m) => String(m.driverId) !== offId)
  const standby = matched.filter((m) => m.standby)
  const routeMatches = matched.filter((m) => !m.standby)
  const matchedIds = new Set(matched.map((m) => String(m.driverId)))
  const others = (allDrivers?.data || [])
    .filter((d) => String(d._id) !== offId && !matchedIds.has(String(d._id)))
    .map((d) => ({ driverId: d._id, name: d.userId?.name || 'Driver', vehiclePlate: d.vehiclePlate }))
  const total = matched.length + others.length

  const save = useMutation({
    mutationFn: () => subscriptionsApi.setDayCover(planId, date, driverId),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['subscription', planId] })
      qc.invalidateQueries({ queryKey: ['subscriptions'] })
      qc.invalidateQueries({ queryKey: ['standby'] })
      toast.success(res?.message || 'Day covered')
      const picked = [...matched, ...others].find((m) => String(m.driverId) === driverId)
      setDriverId('')
      onDone?.(picked || { driverId })
    },
    onError: (err) => toast.error(err?.message || 'Failed to set cover'),
  })

  const matchLabel = (m) =>
    `${m.name} · ${m.vehiclePlate || 'no plate'}${m.km != null ? ` · ${m.km} km off` : ''}${m.maxRiders ? ` · ${m.load}/${m.maxRiders}` : ''}${clashText(m.clash)}`

  return (
    <div className="flex items-center gap-2 mt-2">
      <select
        value={driverId}
        onChange={(e) => setDriverId(e.target.value)}
        disabled={isLoading}
        className="flex-1 min-w-0 px-2 py-1.5 text-xs text-gray-700 border border-gray-300 rounded-md bg-white focus:outline-none focus:border-orange-500"
      >
        <option value="">{isLoading ? 'Loading drivers...' : total ? 'Choose a driver' : 'No approved Tempu drivers'}</option>
        {standby.length > 0 && (
          <optgroup label="Standby today">
            {standby.map((m) => (
              <option key={String(m.driverId)} value={String(m.driverId)}>Standby · {matchLabel(m)}</option>
            ))}
          </optgroup>
        )}
        {routeMatches.length > 0 && (
          <optgroup label="Route matches">
            {routeMatches.map((m) => (
              <option key={String(m.driverId)} value={String(m.driverId)}>{matchLabel(m)}</option>
            ))}
          </optgroup>
        )}
        {others.length > 0 && (
          <optgroup label="Other Tempu drivers">
            {others.map((m) => (
              <option key={String(m.driverId)} value={String(m.driverId)}>
                {m.name} · {m.vehiclePlate || 'no plate'} · not a route match
              </option>
            ))}
          </optgroup>
        )}
      </select>
      <Button size="xs" onClick={() => save.mutate()} disabled={!driverId} loading={save.isPending}>Save</Button>
      {onCancel && <Button size="xs" variant="ghost" onClick={() => { setDriverId(''); onCancel() }}>Cancel</Button>}
    </div>
  )
}
