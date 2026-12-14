import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Eye, Pause, Play, Users } from '@/components/ui/icons'
import { DataTable } from '../../components/shared/DataTable'
import { Pagination } from '../../components/shared/Pagination'
import { StatusBadge } from '../../components/shared/StatusBadge'
import { PageHeader } from '../../components/shared/PageHeader'
import { FilterBar } from '../../components/shared/FilterBar'
import { Tabs } from '../../components/ui/Tabs'
import { Modal } from '../../components/ui/Modal'
import { Avatar } from '../../components/ui/Avatar'
import { Button } from '../../components/ui/Button'
import { subscriptionsApi } from '../../api/subscriptions.api'
import { driversApi } from '../../api/drivers.api'
import { formatDate, formatCurrency } from '../../utils/format'
import { cn } from '../../utils/cn'
import { AssignDriversModal } from './AssignDriversModal'
import { PURPOSE_LABELS, REASON_LABELS, riderOf, daysText, driverName, idOf } from './subscriptionUi'
import toast from 'react-hot-toast'

const PLAN_OPTIONS = [
  { value: 'daily', label: 'Daily' },
  { value: 'parent', label: 'Parent' },
]

const DRIVER_OPTIONS = [
  { value: 'needs', label: 'Needs driver' },
  { value: 'has', label: 'Has driver' },
]

export default function SubscriptionList() {
  const qc = useQueryClient()
  const [page, setPage] = useState(1)
  const [statusTab, setStatusTab] = useState('')
  const [plan, setPlan] = useState('')
  const [driverFilter, setDriverFilter] = useState('')
  const [selected, setSelected] = useState(null)
  const [assignFor, setAssignFor] = useState(null)

  const { data, isLoading } = useQuery({
    queryKey: ['subscriptions', page, statusTab, plan],
    queryFn: () =>
      subscriptionsApi.list({ page, limit: 20, status: statusTab || undefined, plan: plan || undefined }),
    keepPreviousData: true,
  })

  const updateStatus = useMutation({
    mutationFn: ({ id, status }) => subscriptionsApi.updateStatus(id, status),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['subscriptions'] }); toast.success('Updated') },
    onError: (err) => toast.error(err?.message || 'Failed'),
  })

  const allSubs = data?.data?.subscriptions || data?.data || []
  // Driver filter works on the loaded page only (the API has no such filter).
  const subs = driverFilter === 'needs'
    ? allSubs.filter((s) => !s.primaryDriver)
    : driverFilter === 'has'
      ? allSubs.filter((s) => !!s.primaryDriver)
      : allSubs
  const pagination = data?.pagination || { total: 0, pages: 1, page: 1, limit: 20 }

  const tabs = [
    { value: '', label: 'All' },
    { value: 'active', label: 'Active' },
    { value: 'paused', label: 'Paused' },
    { value: 'cancelled', label: 'Cancelled' },
    { value: 'expired', label: 'Expired' },
  ]

  // Six columns so the table fits a laptop screen without scrolling sideways.
  const columns = [
    {
      key: 'riderName',
      header: 'Rider',
      render: (_, row) => (
        <div className="flex items-center gap-2.5 min-w-0">
          <Avatar name={riderOf(row) || row.userId?.name} size="xs" />
          <div className="leading-tight min-w-0">
            <p className="text-[13px] font-medium text-gray-900 truncate">{riderOf(row) || row.userId?.name || '-'}</p>
            <p className="text-[11px] text-gray-400 truncate">
              {PURPOSE_LABELS[row.purpose] || (row.plan === 'parent' ? 'School' : 'Other')}
              {row.userId?.name && riderOf(row) && riderOf(row) !== row.userId.name ? ` · for ${row.userId.name}` : ''}
              {row.userId?.phone ? ` · ${row.userId.phone}` : ''}
            </p>
          </div>
        </div>
      ),
    },
    {
      key: 'pickup',
      header: 'Route & times',
      render: (val, row) => (
        <div className="text-xs leading-tight min-w-0 max-w-[340px]">
          <p className="text-gray-800 truncate" title={`${val?.address} → ${row.dropoff?.address}`}>
            {shortPlace(val?.address)} <span className="text-gray-400">→</span> {shortPlace(row.dropoff?.address)}
          </p>
          <p className="text-gray-500 mt-0.5">
            {row.pickupTime || '-'}{row.dropoffTime ? `, back ${row.dropoffTime}` : ', one way'}
            <span className="text-gray-400"> · {daysText(row.days)}</span>
          </p>
        </div>
      ),
    },
    {
      key: 'primaryDriver',
      header: 'Driver',
      render: (val, row) => val ? (
        <div className="leading-tight">
          <p className="text-[13px] text-gray-900">{driverName(val)}</p>
          <p className="text-[11px] text-gray-400">{val.vehiclePlate}</p>
        </div>
      ) : (
        <button
          onClick={(e) => { e.stopPropagation(); setAssignFor(row) }}
          className="px-2.5 py-1 rounded-full bg-red-50 text-red-600 text-xs font-semibold hover:bg-red-100 whitespace-nowrap"
        >
          Needs driver
        </button>
      ),
    },
    {
      key: 'monthlyPrice',
      header: 'Monthly',
      render: (val) => <span className="font-medium text-gray-900 whitespace-nowrap">{formatCurrency(val)}</span>,
    },
    {
      key: 'status',
      header: 'Status',
      render: (val, row) => (
        <div className="leading-tight">
          <StatusBadge status={val} />
          <p className="text-[11px] text-gray-400 mt-1 whitespace-nowrap">until {formatDate(row.endDate, 'MMM dd')}</p>
        </div>
      ),
    },
    {
      key: '_id',
      header: '',
      render: (id, row) => (
        <div className="flex items-center justify-end gap-1">
          <button title="Assign drivers" onClick={(e) => { e.stopPropagation(); setAssignFor(row) }} className="p-1.5 hover:bg-orange-50 rounded text-gray-400 hover:text-orange-600">
            <Users className="h-4 w-4" />
          </button>
          {row.status === 'active' && (
            <button title="Pause" onClick={(e) => { e.stopPropagation(); updateStatus.mutate({ id, status: 'paused' }) }} className="p-1.5 hover:bg-amber-50 rounded text-gray-400 hover:text-amber-600">
              <Pause className="h-4 w-4" />
            </button>
          )}
          {row.status === 'paused' && (
            <button title="Resume" onClick={(e) => { e.stopPropagation(); updateStatus.mutate({ id, status: 'active' }) }} className="p-1.5 hover:bg-emerald-50 rounded text-gray-400 hover:text-emerald-600">
              <Play className="h-4 w-4" />
            </button>
          )}
          <button title="Details" onClick={(e) => { e.stopPropagation(); setSelected(row) }} className="p-1.5 hover:bg-orange-50 rounded text-gray-400 hover:text-orange-600">
            <Eye className="h-4 w-4" />
          </button>
        </div>
      ),
    },
  ]

  return (
    <div>
      <PageHeader title="Subscriptions" description="Monthly plans, their Tempu drivers and day covers" />

      <div className="bg-white border border-gray-200">
        <div className="px-5 pt-4">
          <Tabs tabs={tabs} active={statusTab} onChange={(v) => { setStatusTab(v); setPage(1) }} />
        </div>
        <div className="px-5 py-4 border-b border-gray-50">
          <FilterBar
            filters={[
              {
                placeholder: 'All Plans',
                value: plan,
                onChange: (v) => { setPlan(v); setPage(1) },
                options: PLAN_OPTIONS,
              },
              {
                placeholder: 'All Drivers',
                value: driverFilter,
                onChange: setDriverFilter,
                options: DRIVER_OPTIONS,
              },
            ]}
          />
        </div>

        <DataTable columns={columns} data={subs} isLoading={isLoading} emptyTitle="No subscriptions found" onRowClick={setSelected} />

        {pagination.total > 0 && (
          <Pagination page={page} totalPages={pagination.pages} total={pagination.total} limit={20} onPageChange={setPage} />
        )}
      </div>

      <Modal open={!!selected} onClose={() => setSelected(null)} title="Monthly plan" size="lg">
        {selected && <SubscriptionDetail row={selected} onAssign={(s) => setAssignFor(s)} />}
      </Modal>

      {assignFor && <AssignDriversModal key={assignFor._id} sub={assignFor} open onClose={() => setAssignFor(null)} />}
    </div>
  )
}

const HISTORY_BY = { passenger: 'Passenger', driver: 'Driver', admin: 'Admin', system: 'System' }
const HISTORY_DOT = { passenger: 'bg-sky-400', driver: 'bg-amber-400', admin: 'bg-orange-500', system: 'bg-gray-300' }

// "Koteshwor, Kathmandu" -> "Koteshwor" for the narrow list column.
function shortPlace(a) {
  return String(a || '-').split(',')[0]
}

function SubscriptionDetail({ row, onAssign }) {
  // Full plan: backups and day covers only come from the detail endpoint.
  const { data } = useQuery({
    queryKey: ['subscription', row._id],
    queryFn: () => subscriptionsApi.get(row._id),
  })
  const sub = data?.data || row

  const extra = [
    sub.childName && { label: 'Child Name', value: sub.childName },
    sub.childAge && { label: 'Child Age', value: sub.childAge },
    sub.schoolName && { label: 'School', value: sub.schoolName },
    sub.businessName && { label: 'Business Name', value: sub.businessName },
    sub.businessAddress && { label: 'Business Address', value: sub.businessAddress },
    sub.goodsType && { label: 'Goods Type', value: sub.goodsType },
  ].filter(Boolean)

  const covers = [...(sub.dayCovers || [])].sort((a, b) => (a.date < b.date ? -1 : 1))

  return (
    <div className="space-y-4">
      {/* Summary */}
      <div className="rounded-lg border border-gray-200 p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-base font-semibold text-gray-900">
              {riderOf(sub) || sub.userId?.name}
              <span className="ml-2 text-xs font-normal text-gray-400">{PURPOSE_LABELS[sub.purpose] || sub.purpose}</span>
            </p>
            <p className="text-sm text-gray-700 mt-1">{sub.pickup?.address} <span className="text-gray-400">→</span> {sub.dropoff?.address}</p>
            <p className="text-xs text-gray-500 mt-1">
              {sub.pickupTime}{sub.dropoffTime ? `, back ${sub.dropoffTime}` : ', one way'} · {daysText(sub.days)}
            </p>
          </div>
          <div className="text-right shrink-0">
            <StatusBadge status={sub.status} />
            <p className="text-sm font-semibold text-gray-900 mt-1">{formatCurrency(sub.monthlyPrice)}<span className="text-xs font-normal text-gray-400">/month</span></p>
            <p className="text-[11px] text-gray-400">{formatDate(sub.startDate, 'MMM dd')} – {formatDate(sub.endDate, 'MMM dd, yyyy')}</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-x-5 gap-y-1 mt-3 pt-3 border-t border-gray-100 text-xs text-gray-500">
          <span>Booked by <span className="text-gray-800">{sub.userId?.name}</span> {sub.userId?.phone}</span>
          {sub.riderPhone && <span>Rider phone <span className="text-gray-800">{sub.riderPhone}</span></span>}
          {extra.map(({ label, value }) => <span key={label}>{label} <span className="text-gray-800">{value}</span></span>)}
          <span>Skipped <span className="text-gray-800">{(sub.skips || []).length}</span></span>
          <span>Rider no-shows <span className="text-gray-800">{(sub.noShows || []).filter((n) => n.who === 'rider').length}</span></span>
          <span>Driver no-shows <span className={cn('text-gray-800', (sub.noShows || []).some((n) => n.who === 'driver') && 'text-red-600 font-semibold')}>{(sub.noShows || []).filter((n) => n.who === 'driver').length}</span></span>
        </div>
      </div>

      {/* Drivers */}
      <div className="border border-gray-200 rounded-lg p-3">
        <div className="flex items-center justify-between mb-2">
          <p className="text-sm font-semibold text-gray-900">Drivers</p>
          <Button size="xs" variant="outline" onClick={() => onAssign(sub)}>
            {sub.primaryDriver ? 'Change drivers' : 'Assign drivers'}
          </Button>
        </div>
        <div className="space-y-1.5 text-sm">
          <div className="flex items-center gap-2">
            <span className="w-20 text-xs text-gray-400">Main</span>
            {sub.primaryDriver ? (
              <DriverLine d={sub.primaryDriver} />
            ) : (
              <span className="px-2 py-0.5 rounded bg-red-50 text-red-600 text-xs font-semibold">Needs driver</span>
            )}
          </div>
          {(sub.backupDrivers || []).length === 0 ? (
            <div className="flex items-center gap-2">
              <span className="w-20 text-xs text-gray-400">Backups</span>
              <span className="text-xs text-gray-400 italic">None</span>
            </div>
          ) : (
            sub.backupDrivers.map((b, i) => (
              <div key={idOf(b)} className="flex items-center gap-2">
                <span className="w-20 text-xs text-gray-400">Backup {i + 1}</span>
                <DriverLine d={b} />
              </div>
            ))
          )}
          {sub.assignedAt && <p className="text-[11px] text-gray-400 pt-1">Assigned {formatDate(sub.assignedAt)}</p>}
        </div>
      </div>

      {/* Day covers */}
      <div>
        <p className="text-sm font-semibold text-gray-900 mb-2">Days off and covers ({covers.length})</p>
        {covers.length === 0 ? (
          <p className="text-xs text-gray-400 bg-gray-50 rounded-lg p-3">No days off recorded.</p>
        ) : (
          <div className="border border-gray-200 rounded-lg divide-y divide-gray-100">
            {covers.map((c) => <CoverRow key={c.date} sub={sub} cover={c} />)}
          </div>
        )}
      </div>

      {/* History: everything that happened to this plan */}
      <div>
        <p className="text-sm font-semibold text-gray-900 mb-2">History</p>
        {(sub.history || []).length === 0 ? (
          <p className="text-xs text-gray-400 bg-gray-50 rounded-lg p-3">Nothing recorded yet.</p>
        ) : (
          <ol className="border-l border-gray-200 ml-1.5 space-y-2.5">
            {[...sub.history].reverse().map((h, i) => (
              <li key={i} className="pl-4 relative">
                <span className={cn('absolute -left-[5px] top-1.5 h-2.5 w-2.5 rounded-full', HISTORY_DOT[h.by] || 'bg-gray-300')} />
                <p className="text-[13px] text-gray-800">{h.action}</p>
                <p className="text-[11px] text-gray-400">
                  {formatDate(h.at, 'MMM dd, yyyy HH:mm')} · {HISTORY_BY[h.by] || h.by}{h.byName ? ` (${h.byName})` : ''}
                </p>
              </li>
            ))}
          </ol>
        )}
      </div>

      {sub.missedDays?.length > 0 && (
        <div>
          <p className="text-xs text-gray-400 mb-2">Missed Days ({sub.missedDays.length})</p>
          <div className="flex flex-wrap gap-2">
            {sub.missedDays.map((d, i) => (
              <span key={i} className="text-xs bg-red-50 text-red-600 px-2 py-1 rounded">{formatDate(d)}</span>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

function DriverLine({ d }) {
  return (
    <span className="text-gray-900">
      <span className="font-medium">{driverName(d)}</span>
      <span className="text-xs text-gray-400"> {[d?.userId?.phone, d?.vehiclePlate].filter(Boolean).join(' · ')}</span>
    </span>
  )
}

// One day off. No cover -> highlighted, with a picker: plan matches first, then any approved Tempu driver.
function CoverRow({ sub, cover }) {
  const qc = useQueryClient()
  const [picking, setPicking] = useState(false)
  const [driverId, setDriverId] = useState('')
  const noCover = !cover.coverDriver

  const { data, isLoading: matchesLoading } = useQuery({
    queryKey: ['subscription-matches', sub._id],
    queryFn: () => subscriptionsApi.getDriverMatches(sub._id),
    enabled: picking,
  })
  // Matches leave out drivers who are full or off-route, which is often who
  // is left when no backup is free, so also offer any approved Tempu driver.
  const { data: allDrivers, isLoading: driversLoading } = useQuery({
    queryKey: ['subscription-driver-search'],
    queryFn: () => driversApi.list({ status: 'approved', vehicleType: 'tuktuk', limit: 100 }),
    enabled: picking,
  })
  const isLoading = matchesLoading || driversLoading
  const offId = idOf(cover.offDriver)
  const matched = (data?.data?.matches || []).filter((m) => String(m.driverId) !== offId)
  const matchedIds = new Set(matched.map((m) => String(m.driverId)))
  const others = (allDrivers?.data || [])
    .filter((d) => String(d._id) !== offId && !matchedIds.has(String(d._id)))
    .map((d) => ({ driverId: d._id, name: d.userId?.name || 'Driver', vehiclePlate: d.vehiclePlate, other: true }))
  const options = [...matched, ...others]

  const save = useMutation({
    mutationFn: () => subscriptionsApi.setDayCover(sub._id, cover.date, driverId),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['subscription', sub._id] })
      qc.invalidateQueries({ queryKey: ['subscriptions'] })
      toast.success(res?.message || 'Day covered')
      setPicking(false)
      setDriverId('')
    },
    onError: (err) => toast.error(err?.message || 'Failed to set cover'),
  })

  return (
    <div className={cn('px-3 py-2.5', noCover && 'bg-red-50/60')}>
      <div className="flex items-center gap-3 text-xs">
        <span className="w-24 font-medium text-gray-900">{formatDate(cover.date, 'EEE, MMM dd')}</span>
        <div className="flex-1 leading-tight">
          <p className="text-gray-700">
            Off: {cover.offDriver ? driverName(cover.offDriver) : '-'}
            <span className="text-gray-400"> · {REASON_LABELS[cover.reason] || cover.reason || '-'}</span>
          </p>
          <p className="text-gray-500">
            Cover: {noCover ? <span className="font-semibold text-red-600">No cover</span> : <span className="text-gray-800">{driverName(cover.coverDriver)}</span>}
          </p>
        </div>
        {!picking && (
          <Button size="xs" variant={noCover ? 'primary' : 'secondary'} onClick={() => setPicking(true)}>
            {noCover ? 'Pick driver' : 'Change'}
          </Button>
        )}
      </div>
      {picking && (
        <div className="flex items-center gap-2 mt-2">
          <select
            value={driverId}
            onChange={(e) => setDriverId(e.target.value)}
            disabled={isLoading}
            className="flex-1 px-2 py-1.5 text-xs text-gray-700 border border-gray-300 rounded-md bg-white focus:outline-none focus:border-orange-500"
          >
            <option value="">{isLoading ? 'Loading drivers...' : options.length ? 'Choose a driver' : 'No approved Tempu drivers'}</option>
            {options.map((m) => (
              <option key={String(m.driverId)} value={String(m.driverId)}>
                {m.other
                  ? `${m.name} · ${m.vehiclePlate || 'no plate'} · not a route match`
                  : `${m.name} · ${m.vehiclePlate || 'no plate'} · ${m.km} km off · ${m.load}/${m.maxRiders}${m.clash ? ' · busy then' : ''}`}
              </option>
            ))}
          </select>
          <Button size="xs" onClick={() => save.mutate()} disabled={!driverId} loading={save.isPending}>Save</Button>
          <Button size="xs" variant="ghost" onClick={() => { setPicking(false); setDriverId('') }}>Cancel</Button>
        </div>
      )}
    </div>
  )
}
