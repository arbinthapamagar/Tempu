import { useEffect, useMemo, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { ChevronDown, Search, Star, X } from '@/components/ui/icons'
import { Modal } from '../../components/ui/Modal'
import { Button } from '../../components/ui/Button'
import { Badge } from '../../components/ui/Badge'
import { Avatar } from '../../components/ui/Avatar'
import { TableSpinner } from '../../components/ui/Spinner'
import { subscriptionsApi } from '../../api/subscriptions.api'
import { driversApi } from '../../api/drivers.api'
import { cn } from '../../utils/cn'
import toast from 'react-hot-toast'
import { LEVEL_VARIANTS, riderOf, idOf, driverName } from './subscriptionUi'

const MAX_BACKUPS = 3

// Pick a main driver and up to 3 ordered backups for one monthly plan.
// Mount it fresh per plan (key) so picks reset.
export function AssignDriversModal({ sub, open, onClose }) {
  const qc = useQueryClient()
  const id = sub?._id
  // null = untouched, so the plan's current drivers are shown.
  const [picks, setPicks] = useState(null)
  const [searchOpen, setSearchOpen] = useState(false)
  const [search, setSearch] = useState('')

  const { data, isLoading } = useQuery({
    queryKey: ['subscription-matches', id],
    queryFn: () => subscriptionsApi.getDriverMatches(id),
    enabled: open && !!id,
  })
  const signedUp = data?.data?.signedUp ?? 0
  const matches = useMemo(() => data?.data?.matches || [], [data])
  const showSearch = searchOpen || (!isLoading && matches.length === 0)

  // Fallback list: approved Tempu drivers, searched on the server by name,
  // phone or plate (typing waits a moment before asking).
  const [term, setTerm] = useState('')
  useEffect(() => {
    const t = setTimeout(() => setTerm(search.trim()), 300)
    return () => clearTimeout(t)
  }, [search])
  const { data: allDrivers, isLoading: driversLoading } = useQuery({
    queryKey: ['subscription-driver-search', term],
    queryFn: () => driversApi.list({ status: 'approved', vehicleType: 'tuktuk', limit: 20, search: term || undefined }),
    enabled: open && showSearch,
  })

  // Start from the plan's current drivers, else the match flags.
  const initial = useMemo(() => {
    const main = idOf(sub?.primaryDriver) || idOf(matches.find((m) => m.isMain)?.driverId)
    let backups = (sub?.backupDrivers || []).map(idOf)
    if (!backups.length) backups = matches.filter((m) => m.isBackup).map((m) => String(m.driverId))
    return { mainId: main || null, backupIds: backups.filter((b) => b && b !== main).slice(0, MAX_BACKUPS) }
  }, [sub, matches])
  const { mainId, backupIds } = picks || initial
  const setBackupIds = (fn) => setPicks((p) => {
    const cur = p || initial
    return { ...cur, backupIds: typeof fn === 'function' ? fn(cur.backupIds) : fn }
  })

  // id -> display info, from every source we have.
  const lookup = useMemo(() => {
    const map = {}
    const add = (d) => {
      const k = idOf(d)
      if (k && typeof d === 'object') map[k] = { name: driverName(d), phone: d.userId?.phone || d.phone, plate: d.vehiclePlate }
    }
    add(sub?.primaryDriver)
    ;(sub?.backupDrivers || []).forEach(add)
    ;(allDrivers?.data || []).forEach(add)
    matches.forEach((m) => { map[String(m.driverId)] = { name: m.name, phone: m.phone, plate: m.vehiclePlate } })
    return map
  }, [sub, allDrivers, matches])

  const searchResults = useMemo(() => allDrivers?.data || [], [allDrivers])

  const makeMain = (did) => {
    setPicks({ mainId: did, backupIds: backupIds.filter((x) => x !== did) })
  }
  const toggleBackup = (did) => {
    if (backupIds.includes(did)) return setBackupIds((b) => b.filter((x) => x !== did))
    if (backupIds.length >= MAX_BACKUPS) return toast.error(`Up to ${MAX_BACKUPS} backups`)
    setPicks({ mainId: did === mainId ? null : mainId, backupIds: [...backupIds, did] })
  }
  const move = (i, dir) => {
    setBackupIds((b) => {
      const j = i + dir
      if (j < 0 || j >= b.length) return b
      const next = [...b]
      ;[next[i], next[j]] = [next[j], next[i]]
      return next
    })
  }

  const save = useMutation({
    mutationFn: () => subscriptionsApi.assignDriver(id, mainId, backupIds),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['subscriptions'] })
      qc.invalidateQueries({ queryKey: ['subscription', id] })
      qc.invalidateQueries({ queryKey: ['subscription-matches', id] })
      toast.success('Drivers assigned')
      onClose()
    },
    onError: (err) => toast.error(err?.message || 'Failed to assign'),
  })

  const pickButtons = (did) => (
    <div className="flex items-center justify-end gap-1">
      <button
        onClick={() => makeMain(did)}
        className={cn('px-2 py-1 text-[11px] font-medium rounded border',
          mainId === did ? 'bg-orange-600 border-orange-600 text-white' : 'border-gray-300 text-gray-600 hover:border-orange-500 hover:text-orange-600')}
      >
        Main
      </button>
      <button
        onClick={() => toggleBackup(did)}
        className={cn('px-2 py-1 text-[11px] font-medium rounded border',
          backupIds.includes(did) ? 'bg-blue-600 border-blue-600 text-white' : 'border-gray-300 text-gray-600 hover:border-blue-500 hover:text-blue-600')}
      >
        {backupIds.includes(did) ? `Backup ${backupIds.indexOf(did) + 1}` : 'Backup'}
      </button>
    </div>
  )

  const th = 'px-3 py-2 text-left text-[11px] font-semibold uppercase tracking-wide text-gray-500'
  const td = 'px-3 py-2 text-xs text-gray-700 align-middle'

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Assign drivers${riderOf(sub) ? ` - ${riderOf(sub)}` : ''}`}
      size="full"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button onClick={() => save.mutate()} loading={save.isPending} disabled={!mainId}>Save drivers</Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="text-xs text-gray-500">
          {sub?.pickup?.address} <span className="text-gray-400">-&gt;</span> {sub?.dropoff?.address}
          {sub?.pickupTime && <> · Going {sub.pickupTime}</>}
          {sub?.dropoffTime && <> · Return {sub.dropoffTime}</>}
        </div>

        {/* Current picks */}
        <div className="border border-gray-200 rounded-lg p-3 space-y-2">
          <div className="flex items-center gap-2 text-sm">
            <span className="w-20 text-xs text-gray-400">Main</span>
            {mainId ? (
              <span className="font-medium text-gray-900">
                {lookup[mainId]?.name || 'Driver'} <span className="text-xs text-gray-400">{lookup[mainId]?.plate}</span>
              </span>
            ) : (
              <Badge variant="danger">Pick a main driver</Badge>
            )}
          </div>
          {backupIds.length === 0 && (
            <div className="flex items-center gap-2 text-sm">
              <span className="w-20 text-xs text-gray-400">Backups</span>
              <span className="text-xs text-gray-400 italic">None (optional, up to {MAX_BACKUPS})</span>
            </div>
          )}
          {backupIds.map((b, i) => (
            <div key={b} className="flex items-center gap-2 text-sm">
              <span className="w-20 text-xs text-gray-400">Backup {i + 1}</span>
              <span className="flex-1 font-medium text-gray-900">
                {lookup[b]?.name || 'Driver'} <span className="text-xs text-gray-400">{lookup[b]?.plate}</span>
              </span>
              <button onClick={() => move(i, -1)} disabled={i === 0} title="Move up" className="p-1 rounded hover:bg-gray-100 text-gray-500 disabled:opacity-30">
                <ChevronDown className="h-4 w-4 rotate-180" />
              </button>
              <button onClick={() => move(i, 1)} disabled={i === backupIds.length - 1} title="Move down" className="p-1 rounded hover:bg-gray-100 text-gray-500 disabled:opacity-30">
                <ChevronDown className="h-4 w-4" />
              </button>
              <button onClick={() => toggleBackup(b)} title="Remove" className="p-1 rounded hover:bg-red-50 text-gray-400 hover:text-red-600">
                <X className="h-4 w-4" />
              </button>
            </div>
          ))}
          <p className="text-[11px] text-gray-400">Backups are asked in this order when the main driver is off.</p>
        </div>

        {/* Suggested drivers */}
        <div>
          <div className="flex items-center justify-between mb-2">
            <p className="text-sm font-semibold text-gray-900">Suggested drivers</p>
            <p className="text-xs text-gray-500">{signedUp} Tempu driver{signedUp === 1 ? '' : 's'} signed up</p>
          </div>
          {isLoading ? (
            <TableSpinner />
          ) : matches.length === 0 ? (
            <p className="text-xs text-gray-500 bg-gray-50 rounded-lg p-3">
              No signed-up driver fits this route and time. Search all approved Tempu drivers below.
            </p>
          ) : (
            <div className="overflow-x-auto border border-gray-200 rounded-lg">
              <table className="w-full">
                <thead className="bg-gray-50 border-b border-gray-200">
                  <tr>
                    <th className={th}>Driver</th>
                    <th className={th}>Level</th>
                    <th className={th}>Rating</th>
                    <th className={th}>Rides</th>
                    <th className={th}>Plate</th>
                    <th className={th}>Route</th>
                    <th className={th}>Load</th>
                    <th className={th}></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {matches.map((m) => {
                    const did = String(m.driverId)
                    const full = m.maxRiders && m.load >= m.maxRiders
                    return (
                      <tr key={did} className={cn('hover:bg-gray-50', (mainId === did || backupIds.includes(did)) && 'bg-orange-50/40')}>
                        <td className={td}>
                          <div className="flex items-center gap-2">
                            <Avatar src={m.avatarUrl} name={m.name} size="xxs" />
                            <div className="leading-tight">
                              <p className="text-[13px] font-medium text-gray-900">
                                {m.name || '-'}
                                {m.isMain && <span className="ml-1 text-[10px] text-orange-600">(current main)</span>}
                                {m.isBackup && <span className="ml-1 text-[10px] text-blue-600">(current backup)</span>}
                              </p>
                              <p className="text-[11px] text-gray-400">{m.phone}</p>
                            </div>
                          </div>
                        </td>
                        <td className={td}><Badge variant={LEVEL_VARIANTS[m.level] || 'default'} className="capitalize">{m.level || 'basic'}</Badge></td>
                        <td className={td}>
                          <span className="inline-flex items-center gap-0.5"><Star className="h-3 w-3 text-amber-500" />{Number(m.rating || 0).toFixed(1)}</span>
                        </td>
                        <td className={td}>{m.totalRides ?? 0}</td>
                        <td className={td}>
                          <p>{m.vehiclePlate || '-'}</p>
                          {m.vehicleModel && <p className="text-[11px] text-gray-400">{m.vehicleModel}</p>}
                        </td>
                        <td className={td}>
                          <p className="truncate max-w-[160px]" title={m.routeLabel}>{m.routeLabel}</p>
                          <p className="text-[11px] text-gray-400">{m.km} km off route</p>
                          {m.clash && <p className="text-[11px] text-red-600 max-w-[200px]" title={m.clash}>Busy then: {m.clash.replace(/^Already drives /, '')}</p>}
                        </td>
                        <td className={td}>
                          <span className={cn(full && 'text-red-600 font-medium')}>{m.load ?? 0}/{m.maxRiders ?? '-'}</span>
                        </td>
                        <td className={td}>{pickButtons(did)}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Fallback: any approved Tempu driver */}
        <div>
          {!showSearch ? (
            <button onClick={() => setSearchOpen(true)} className="text-xs font-medium text-orange-600 hover:underline">
              Search any approved Tempu driver
            </button>
          ) : (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-semibold text-gray-900">Any approved Tempu driver</p>
                <div className="relative">
                  <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-gray-400 pointer-events-none" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Name, phone or plate"
                    className="w-[220px] pl-8 pr-3 py-1.5 text-xs text-gray-700 border border-gray-300 rounded-md bg-white focus:outline-none focus:border-orange-500"
                  />
                </div>
              </div>
              {driversLoading ? (
                <TableSpinner />
              ) : searchResults.length === 0 ? (
                <p className="text-xs text-gray-500 bg-gray-50 rounded-lg p-3">No approved Tempu driver found.</p>
              ) : (
                <div className="border border-gray-200 rounded-lg divide-y divide-gray-100">
                  {searchResults.map((d) => {
                    const did = String(d._id)
                    return (
                      <div key={did} className="flex items-center gap-3 px-3 py-2">
                        <Avatar src={d.userId?.avatarUrl} name={d.userId?.name} size="xxs" />
                        <div className="flex-1 leading-tight">
                          <p className="text-[13px] font-medium text-gray-900">{d.userId?.name || '-'}</p>
                          <p className="text-[11px] text-gray-400">
                            {d.userId?.phone} · {d.vehiclePlate || 'No plate'} · {Number(d.rating || 0).toFixed(1)} rating · {d.totalRides ?? 0} rides
                          </p>
                        </div>
                        {pickButtons(did)}
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </Modal>
  )
}
