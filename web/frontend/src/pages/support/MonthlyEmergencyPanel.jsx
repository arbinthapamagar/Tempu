import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle } from '@/components/ui/icons'
import { Button } from '../../components/ui/Button'
import { subscriptionsApi } from '../../api/subscriptions.api'
import { CoverPicker } from '../subscriptions/CoverPicker'
import { REASON_LABELS, idOf } from '../subscriptions/subscriptionUi'
import { formatDate } from '../../utils/format'
import toast from 'react-hot-toast'

// Monthly driver can't drive at short notice: mark them off, then cover each plan by hand.
// Mount with key={ticket._id} so state resets per ticket.
export function MonthlyEmergencyPanel({ ticket }) {
  const qc = useQueryClient()
  const em = ticket.subscriptionEmergency
  const driverId = idOf(em.driverId) || idOf(ticket.driverId)
  const driverName = em.driverId?.name || ticket.driverId?.name || ticket.driverId?.userId?.name || 'Driver'
  const [plans, setPlans] = useState(null)
  const [covered, setCovered] = useState({}) // planId -> driver name
  const [picking, setPicking] = useState(null)

  const markOff = useMutation({
    mutationFn: () => subscriptionsApi.markDriverOff({ driverId, date: em.date, reason: em.reason, ticketId: ticket._id }),
    onSuccess: (res) => {
      const list = res?.data?.plans || []
      setPlans(list)
      setPicking(list[0]?._id || null)
      qc.invalidateQueries({ queryKey: ['subscriptions'] })
      qc.invalidateQueries({ queryKey: ['standby'] })
      toast.success(res?.message || `${res?.data?.driver?.name || driverName} marked off`)
    },
    onError: (err) => toast.error(err?.message || 'Could not mark driver off'),
  })

  const left = plans ? plans.filter((p) => !covered[p._id]).length : 0

  return (
    <div className="px-4 py-3 border-b border-red-200 bg-red-50/70 text-xs">
      <div className="flex items-start gap-3">
        <AlertTriangle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" />
        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold text-red-700">Monthly driver emergency</p>
          <p className="text-gray-700 mt-0.5">
            <span className="font-medium">{driverName}</span>
            <span className="text-gray-400"> · </span>
            {em.date ? formatDate(em.date, 'EEE, MMM dd') : '-'}
            <span className="text-gray-400"> · </span>
            {REASON_LABELS[em.reason] || em.reason || '-'}
          </p>
        </div>
        {!plans && (
          <Button size="xs" variant="danger" onClick={() => markOff.mutate()} loading={markOff.isPending} disabled={!driverId || !em.date}>
            Mark driver off & find covers
          </Button>
        )}
      </div>

      {plans && (
        <div className="mt-3 bg-white border border-gray-200 rounded-lg divide-y divide-gray-100">
          <p className="px-3 py-2 text-gray-500">
            {plans.length === 0
              ? 'Marked off. No monthly rides that day.'
              : left ? `Marked off. ${left} of ${plans.length} plans still need a cover.` : 'Marked off. Every plan has a cover.'}
          </p>
          {plans.map((p) => (
            <div key={p._id} className={`px-3 py-2.5 ${covered[p._id] ? '' : 'bg-red-50/60'}`}>
              <div className="flex items-center gap-3">
                <div className="flex-1 min-w-0 leading-tight">
                  <p className="text-[13px] font-medium text-gray-900 truncate">
                    {p.riderName || 'Rider'}
                    <span className="ml-1.5 text-gray-400 font-normal">{p.pickupTime}{p.dropoffTime ? `, back ${p.dropoffTime}` : ''}</span>
                  </p>
                  <p className="text-gray-500 truncate">{p.pickup?.address} <span className="text-gray-400">→</span> {p.dropoff?.address}</p>
                  <p className="text-gray-500">
                    Cover: {covered[p._id]
                      ? <span className="text-gray-800">{covered[p._id]}</span>
                      : <span className="font-semibold text-red-600">No cover</span>}
                  </p>
                </div>
                {picking !== p._id && (
                  <Button size="xs" variant={covered[p._id] ? 'secondary' : 'primary'} onClick={() => setPicking(p._id)}>
                    {covered[p._id] ? 'Change' : 'Pick driver'}
                  </Button>
                )}
              </div>
              {picking === p._id && (
                <CoverPicker
                  planId={p._id}
                  date={em.date}
                  excludeDriverId={driverId}
                  onDone={(m) => {
                    setCovered((c) => ({ ...c, [p._id]: m?.name || 'Driver' }))
                    setPicking(plans.find((x) => x._id !== p._id && !covered[x._id])?._id || null)
                  }}
                  onCancel={() => setPicking(null)}
                />
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
