import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { ChevronDown } from '@/components/ui/icons'
import { Modal } from '../../components/ui/Modal'
import { Button } from '../../components/ui/Button'
import { TableSpinner } from '../../components/ui/Spinner'
import { subscriptionsApi } from '../../api/subscriptions.api'
import { formatCurrency } from '../../utils/format'
import { cn } from '../../utils/cn'
import toast from 'react-hot-toast'
import { nepalDate } from './subscriptionUi'

const STATUS_STYLE = {
  on: 'bg-emerald-50 text-emerald-700',
  covering: 'bg-amber-50 text-amber-700',
  released: 'bg-gray-100 text-gray-500',
}

function statusText(duty) {
  if (duty.status === 'covering') return `Covering ${(duty.coverFor || []).length || ''}`.trim()
  if (duty.status === 'released') return 'Released'
  return 'On standby'
}

// Daily standby drivers per area: who is on, who is covering, and the rotation settings.
export function StandbyRoster({ open, onClose }) {
  const qc = useQueryClient()
  const [day, setDay] = useState(0)
  const [showSettings, setShowSettings] = useState(false)
  const date = nepalDate(day)
  const key = ['standby', date]

  const { data, isLoading } = useQuery({
    queryKey: key,
    queryFn: () => subscriptionsApi.getStandby(date),
    enabled: open,
  })
  const roster = data?.data
  const areas = roster?.areas || []
  const put = (res) => qc.setQueryData(key, res)

  const build = useMutation({
    mutationFn: () => subscriptionsApi.buildStandby(date),
    onSuccess: (res) => { put(res); toast.success(res?.message || 'Roster built') },
    onError: (err) => toast.error(err?.message || 'Could not build roster'),
  })

  const replace = useMutation({
    mutationFn: (dutyId) => subscriptionsApi.replaceStandby(dutyId),
    onSuccess: (res) => { put(res); toast.success(res?.message || 'Driver replaced') },
    onError: (err) => toast.error(err?.message || 'Could not replace'),
  })

  return (
    <Modal open={open} onClose={onClose} title="Standby roster" size="xl">
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div className="inline-flex rounded-lg border border-gray-200 p-0.5">
            {['Today', 'Tomorrow'].map((label, i) => (
              <button
                key={label}
                onClick={() => setDay(i)}
                className={cn(
                  'px-3 py-1.5 text-xs font-medium rounded-md',
                  day === i ? 'bg-orange-600 text-white' : 'text-gray-600 hover:bg-gray-50'
                )}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs text-gray-400">{date}</span>
            <Button size="xs" onClick={() => build.mutate()} loading={build.isPending}>Build roster now</Button>
          </div>
        </div>

        {roster?.settings && roster.settings.enabled === false && (
          <p className="text-xs text-amber-700 bg-amber-50 rounded-lg p-3">Standby rotation is turned off. Turn it on in settings below.</p>
        )}

        {isLoading ? (
          <TableSpinner />
        ) : areas.length === 0 ? (
          <p className="text-xs text-gray-400 bg-gray-50 rounded-lg p-3">No standby drivers for this day yet. Build the roster to pick them.</p>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {areas.map((a) => {
              const active = (a.duties || []).filter((d) => d.status !== 'released').length
              return (
                <div key={a.areaKey} className="border border-gray-200 rounded-lg">
                  <div className="flex items-center justify-between px-3 py-2.5 border-b border-gray-100">
                    <div className="leading-tight">
                      <p className="text-sm font-semibold text-gray-900">{a.areaName || a.areaKey}</p>
                      <p className="text-[11px] text-gray-400">{a.monthlyDrivers} monthly drivers · needs {a.need}</p>
                    </div>
                    {active < a.need && (
                      <span className="px-2 py-0.5 rounded bg-red-50 text-red-600 text-[11px] font-semibold">Short {a.need - active}</span>
                    )}
                  </div>
                  {(a.duties || []).length === 0 ? (
                    <p className="px-3 py-2.5 text-xs text-gray-400 italic">No standby driver</p>
                  ) : (
                    <div className="divide-y divide-gray-100">
                      {a.duties.map((d) => (
                        <div key={d._id} className={cn('px-3 py-2 flex items-center gap-3 text-xs', d.status === 'released' && 'opacity-60')}>
                          <div className="flex-1 min-w-0 leading-tight">
                            <p className="text-[13px] font-medium text-gray-900 truncate">{d.driver?.name || 'Driver'}</p>
                            <p className="text-gray-400 truncate">{[d.driver?.phone, d.driver?.vehiclePlate].filter(Boolean).join(' · ')}</p>
                            {(d.coverFor || []).length > 0 && (
                              <p className="text-gray-500 truncate">Covering {d.coverFor.map((c) => c.riderName).join(', ')}</p>
                            )}
                          </div>
                          <span className={cn('px-2 py-0.5 rounded font-semibold whitespace-nowrap', STATUS_STYLE[d.status] || STATUS_STYLE.on)}>
                            {statusText(d)}
                          </span>
                          <span className={cn('whitespace-nowrap', d.feePaid ? 'text-emerald-600' : 'text-gray-400')} title={d.feePaid ? 'Fee paid' : 'Fee not paid yet'}>
                            {formatCurrency(d.fee)}{d.feePaid ? ' ✓' : ''}
                          </span>
                          {d.status !== 'released' && (
                            <Button
                              size="xs"
                              variant="secondary"
                              onClick={() => replace.mutate(d._id)}
                              loading={replace.isPending && replace.variables === d._id}
                            >
                              Replace
                            </Button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}

        <div className="border border-gray-200 rounded-lg">
          <button
            onClick={() => setShowSettings((s) => !s)}
            className="w-full flex items-center justify-between px-3 py-2.5 text-sm font-semibold text-gray-900"
          >
            Settings
            <ChevronDown className={cn('h-4 w-4 text-gray-400 transition-transform', showSettings && 'rotate-180')} />
          </button>
          {showSettings && roster?.settings && (
            <StandbySettings key={JSON.stringify(roster.settings)} settings={roster.settings} />
          )}
        </div>
      </div>
    </Modal>
  )
}

const NUM_FIELDS = [
  { key: 'perDrivers', label: '1 standby per N drivers', min: 1 },
  { key: 'fee', label: 'Fee per day (Rs)', min: 0 },
  { key: 'areaKm', label: 'Area size (km)', min: 1 },
  { key: 'strikeLimit', label: 'Strike limit', min: 1 },
  { key: 'suspendDays', label: 'Suspension days', min: 0 },
]

function StandbySettings({ settings }) {
  const qc = useQueryClient()
  const [form, setForm] = useState(settings)
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }))

  const save = useMutation({
    mutationFn: () => subscriptionsApi.saveStandbySettings({
      enabled: !!form.enabled,
      ...Object.fromEntries(NUM_FIELDS.map((f) => [f.key, Number(form[f.key])])),
    }),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['standby'] })
      toast.success(res?.message || 'Settings saved')
    },
    onError: (err) => toast.error(err?.message || 'Could not save settings'),
  })

  return (
    <div className="px-3 pb-3 border-t border-gray-100 pt-3 space-y-3">
      <label className="flex items-center gap-2 text-sm text-gray-700">
        <input
          type="checkbox"
          checked={!!form.enabled}
          onChange={(e) => set('enabled', e.target.checked)}
          className="h-4 w-4 rounded border-gray-300 text-orange-600 focus:ring-orange-500"
        />
        Standby rotation on
      </label>
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        {NUM_FIELDS.map((f) => (
          <label key={f.key} className="block">
            <span className="block text-[11px] text-gray-500 mb-1">{f.label}</span>
            <input
              type="number"
              min={f.min}
              value={form[f.key] ?? ''}
              onChange={(e) => set(f.key, e.target.value)}
              className="w-full px-2 py-1.5 text-sm text-gray-900 border border-gray-300 rounded-md bg-white focus:outline-none focus:border-orange-500"
            />
          </label>
        ))}
      </div>
      <div className="flex justify-end">
        <Button size="xs" onClick={() => save.mutate()} loading={save.isPending}>Save settings</Button>
      </div>
    </div>
  )
}
