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

  const columns = [
    {
      key: 'userId',
      header: 'Subscriber',
      render: (val) => (
        <div className="flex items-center gap-2">
          <Avatar name={val?.name} size="xxs" />
          <div className="leading-tight">
            <p className="text-[13px] font-medium text-gray-900">{val?.name || '-'}</p>
            <p className="text-[11px] text-gray-400">{val?.phone}</p>
          </div>
        </div>
      ),
    },
    {
      key: 'riderName',
      header: 'Rider',
      render: (_, row) => (
        <div className="leading-tight">
          <p className="text-[13px] text-gray-900">{riderOf(row) || '-'}</p>
          <p className="text-[11px] text-gray-400">
            {PURPOSE_LABELS[row.purpose] || (row.plan === 'parent' ? 'School' : row.purpose || '-')}
          </p>
        </div>
      ),
    },
    {
      key: 'pickup',
      header: 'Route',
      render: (val, row) => (
        <div className="text-xs max-w-[220px]">
          <p className="text-gray-700 truncate" title={val?.address}>{val?.address || '-'}</p>
          <p className="text-gray-400 truncate" title={row.dropoff?.address}>-&gt; {row.dropoff?.address || '-'}</p>
        </div>
      ),
    },
    {
      key: 'pickupTime',
      header: 'Times',
      render: (val, row) => (
        <div className="text-xs text-gray-600 whitespace-nowrap">
          <p>Going: {val || '-'}</p>
          <p>{row.dropoffTime ? `Return: ${row.dropoffTime}` : <span className="text-gray-400">One way</span>}</p>
        </div>
      ),
    },
    {
      key: 'days',
      header: 'Days',
      render: (val) => <span className="text-xs text-gray-600">{daysText(val)}</span>,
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
          className="px-2 py-0.5 rounded bg-red-50 text-red-600 text-xs font-semibold hover:bg-red-100 whitespace-nowrap"
        >
          Needs driver
        </button>
      ),
    },
    {
      key: 'monthlyPrice',
      header: 'Monthly',
      render: (val) => <span className="font-medium text-orange-600">{formatCurrency(val)}</span>,
    },
    {
      key: 'status',
      header: 'Status',
      render: (val) => <StatusBadge status={val} />,
    },
    {
      key: 'startDate',
      header: 'Period',
      render: (val, row) => (
        <div className="text-xs text-gray-600">
          <p>{formatDate(val, 'MMM dd')}</p>
          <p>-&gt; {formatDate(row.endDate, 'MMM dd, yyyy')}</p>
        </div>
      ),
    },
    {
      key: '_id',
      header: 'Actions',
      render: (id, row) => (
        <div className="flex items-center gap-1">
          <button title="View" onClick={(e) => { e.stopPropagation(); setSelected(row) }} className="p-1.5 hover:bg-orange-50 rounded text-gray-400 hover:text-orange-600">
            <Eye className="h-4 w-4" />
          </button>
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

      <Modal open={!!selected} onClose={() => setSelected(null)} title="Subscription Details" size="lg">
        {selected && <SubscriptionDetail row={selected} onAssign={(s) => setAssignFor(s)} />}
      </Modal>

      {assignFor && <AssignDriversModal key={assignFor._id} sub={assignFor} open onClose={() => setAssignFor(null)} />}
    </div>
  )
}

function Field({ label, children }) {
  return (
    <div className="bg-gray-50 rounded-lg p-3">
      <p className="text-xs text-gray-400 mb-0.5">{label}</p>
      <div className="text-sm font-medium text-gray-800">{children || '-'}</div>
    </div>
  )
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
      <div className="grid grid-cols-2 gap-3">
        <Field label="Plan"><StatusBadge status={sub.plan} /></Field>
        <Field label="Status"><StatusBadge status={sub.status} /></Field>
        <Field label="Rider">
          {riderOf(sub) || sub.userId?.name}
          {sub.riderPhone && <span className="block text-xs text-gray-400 font-normal">{sub.riderPhone}</span>}
        </Field>
        <Field label="Purpose">{PURPOSE_LABELS[sub.purpose] || sub.purpose}</Field>
        <Field label="Days">{daysText(sub.days)}</Field>
        <Field label="Vehicle Type"><span className="capitalize">{sub.vehicleType}</span></Field>
        <Field label="Going">{sub.pickupTime}</Field>
        <Field label="Return">{sub.dropoffTime || 'One way'}</Field>
        <Field label="Monthly Price">{formatCurrency(sub.monthlyPrice)}</Field>
        <Field label="Period">{formatDate(sub.startDate)} - {formatDate(sub.endDate)}</Field>
        {extra.map(({ label, value }) => <Field key={label} label={label}>{value}</Field>)}
      </div>
      <div className="grid grid-cols-1 gap-2">
        <Field label="Pickup Address"><span className="font-normal">{sub.pickup?.address}</span></Field>
        <Field label="Drop-off Address"><span className="font-normal">{sub.dropoff?.address}</span></Field>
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
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['subscription', sub._id] })
      qc.invalidateQueries({ queryKey: ['subscriptions'] })
      toast.success('Day covered')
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
                  : `${m.name} · ${m.vehiclePlate || 'no plate'} · ${m.km} km off · ${m.load}/${m.maxRiders}`}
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
