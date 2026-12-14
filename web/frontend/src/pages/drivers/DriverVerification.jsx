import { useState } from 'react'
import { CheckCircle, XCircle, FileText, AlertTriangle, Camera, Clock } from '@/components/ui/icons'
import { Button } from '../../components/ui/Button'
import { Modal } from '../../components/ui/Modal'
import { Textarea } from '../../components/ui/Input'
import { Badge } from '../../components/ui/Badge'
import { StatusBadge } from '../../components/shared/StatusBadge'
import { formatDate, formatRelative } from '../../utils/format'
import { isPdfDoc, SECTION_STATUS } from '../../utils/documents'
import { cn } from '../../utils/cn'

const VEHICLE_TYPE_LABELS = {
  bike: 'Bike',
  scooter: 'Scooter',
  tuktuk: 'Tuk-tuk',
  tuktuk_delivery: 'Tuk-tuk (delivery)',
  comfort: 'Comfort',
  car: 'Car',
  ev: 'EV',
}

const FIELD_LABELS = {
  vehicleType: 'Vehicle type',
  vehiclePlate: 'Number plate',
  vehicleModel: 'Model',
  vehicleColor: 'Colour',
  vehicleYear: 'Year',
  licenseNumber: 'Licence number',
  licenseExpiry: 'Expiry date',
}

// Display order of the detail fields.
const FIELD_ORDER = ['vehicleType', 'vehiclePlate', 'vehicleModel', 'vehicleColor', 'vehicleYear', 'licenseNumber', 'licenseExpiry']

const QUICK_REASONS = {
  selfie: ['Face not clear', 'Not a real selfie', 'Photo too dark/blurred'],
  vehicle: ['Plate number wrong', 'Model does not match photos', 'Details incomplete'],
  licence: ['Licence expired', 'Number does not match photo', 'Photo not readable'],
  bluebook: ['Pages missing', 'Name/plate does not match', 'Photo not readable'],
  photos: ['Number plate not readable', 'Whole vehicle not in frame', 'Photo too dark/blurred'],
  identity: ['ID not readable', 'Police report too old', 'Name does not match'],
}

const fieldLabel = (f) => FIELD_LABELS[f] || f

const DAY = 24 * 60 * 60 * 1000

// Warning for a licence expiry date: past, or within 30 days.
function expiryWarning(value) {
  const left = new Date(value).getTime() - Date.now()
  if (left < 0) return { text: 'Expired', cls: 'text-red-600' }
  if (left < 30 * DAY) return { text: 'Expires soon', cls: 'text-amber-600' }
  return null
}

// Section title, details, files and approve/reject for each part of the sign-up.
export function VerificationPanel({ sections = [], verification, onOpenDoc, onApprove, onReject, busyKey }) {
  const [rejecting, setRejecting] = useState(null)

  if (!sections.length) {
    return <p className="text-sm text-gray-500 py-6 text-center">No sign-up sections to review.</p>
  }

  const v = verification || {}
  const total = v.total ?? sections.length
  const approved = v.approved ?? sections.filter((s) => s.status === 'approved').length

  return (
    <div className="space-y-4">
      {/* Progress */}
      <div>
        <div className="flex flex-wrap items-baseline justify-between gap-2 mb-2">
          <p className="text-sm font-semibold text-gray-900">
            {approved} of {total} sections approved
          </p>
          <p className="text-xs text-gray-500">
            {v.pending || 0} waiting review · {v.rejected || 0} rejected · {v.missing || 0} not sent
          </p>
        </div>
        <div className="flex gap-1">
          {sections.map((s) => (
            <div
              key={s.key}
              title={`${s.label}: ${SECTION_STATUS[s.status]?.label || s.status}`}
              className={cn('h-1.5 flex-1 rounded-full', SECTION_STATUS[s.status]?.bar || 'bg-gray-200')}
            />
          ))}
        </div>
      </div>

      {sections.map((s, i) => (
        <SectionCard
          key={s.key}
          index={i + 1}
          section={s}
          onOpenDoc={onOpenDoc}
          onApprove={() => onApprove(s.key)}
          onReject={() => setRejecting(s)}
          busy={busyKey === s.key}
        />
      ))}

      <SectionRejectModal
        section={rejecting}
        loading={!!rejecting && busyKey === rejecting.key}
        onClose={() => setRejecting(null)}
        onSubmit={(body) => onReject(rejecting.key, body, () => setRejecting(null))}
      />
    </div>
  )
}

function SectionCard({ index, section, onOpenDoc, onApprove, onReject, busy }) {
  const st = SECTION_STATUS[section.status] || SECTION_STATUS.pending
  const fields = FIELD_ORDER.filter((f) => f in (section.fields || {}))
  const docs = section.docs || []
  const missingFiles = docs.some((d) => d.required && !d.doc)
  const blocked = (section.missing || []).length > 0
  const isApproved = section.status === 'approved'

  return (
    <div className={cn('border border-gray-200 border-l-4 rounded-lg bg-white', st.edge)}>
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-gray-100">
        <div className="flex items-center gap-3 min-w-0">
          <span className="h-6 w-6 shrink-0 rounded-full bg-gray-100 text-gray-600 text-xs font-semibold flex items-center justify-center">
            {index}
          </span>
          <h3 className="text-sm font-semibold text-gray-900 truncate">{section.label}</h3>
          <Badge variant={st.variant}>{st.label}</Badge>
        </div>
        <div className="flex items-center gap-2">
          <Button
            size="xs"
            variant="success"
            icon={CheckCircle}
            onClick={onApprove}
            disabled={blocked || isApproved || busy}
            title={
              missingFiles ? 'Required files not sent yet'
                : blocked ? 'Required details not sent yet'
                  : isApproved ? 'Already approved' : undefined
            }
          >
            {isApproved ? 'Approved' : 'Approve section'}
          </Button>
          <Button size="xs" variant="outlineDanger" icon={XCircle} onClick={onReject} disabled={busy}>
            Reject…
          </Button>
        </div>
      </div>

      <div className="p-4 space-y-3">
        {/* Review state */}
        {section.status === 'rejected' && section.reason && (
          <div className="flex items-start gap-2 rounded-lg bg-red-50 border border-red-100 px-3 py-2">
            <XCircle className="h-4 w-4 text-red-500 shrink-0 mt-0.5" />
            <div className="text-sm min-w-0">
              <p className="text-red-700 break-words">{section.reason}</p>
              {section.reviewedAt && (
                <p className="text-xs text-red-400 mt-0.5" title={formatDate(section.reviewedAt)}>
                  Rejected {formatRelative(section.reviewedAt)}
                </p>
              )}
            </div>
          </div>
        )}
        {isApproved && section.reviewedAt && (
          <p className="text-xs text-emerald-600" title={formatDate(section.reviewedAt)}>
            Approved {formatRelative(section.reviewedAt)}
          </p>
        )}
        {section.status === 'pending' && (
          <p className="flex items-center gap-1.5 text-xs text-amber-600">
            <Clock className="h-3.5 w-3.5" /> Waiting for your review
          </p>
        )}
        {blocked && (
          <p className="flex items-start gap-1.5 text-xs text-amber-700">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-px" />
            <span>Not sent yet: {section.missing.map(fieldLabel).join(', ')}</span>
          </p>
        )}

        {/* Details beside files */}
        <div
          className={cn(
            'grid gap-4',
            fields.length > 0 && docs.length > 0 && 'xl:grid-cols-[minmax(0,320px)_minmax(0,1fr)]'
          )}
        >
          {fields.length > 0 && (
            <div className={cn('grid gap-2 content-start', docs.length ? 'grid-cols-2' : 'grid-cols-2 md:grid-cols-3 xl:grid-cols-5')}>
              {fields.map((f) => (
                <FieldTile key={f} name={f} value={section.fields[f]} />
              ))}
            </div>
          )}
          {docs.length > 0 && (
            <div className="grid gap-3 grid-cols-[repeat(auto-fill,minmax(150px,1fr))]">
              {docs.map((d) => (
                <DocTile key={d.type} item={d} onOpen={onOpenDoc} />
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

function FieldTile({ name, value }) {
  const empty = value === null || value === undefined || String(value).trim() === ''
  let shown = empty ? '-' : String(value)
  let warn = null
  if (!empty && name === 'vehicleType') shown = VEHICLE_TYPE_LABELS[value] || String(value).replace(/_/g, ' ')
  if (!empty && name === 'licenseExpiry') {
    shown = formatDate(value)
    warn = expiryWarning(value)
  }
  return (
    <div className="bg-gray-50 rounded-lg px-3 py-2 min-w-0">
      <p className="text-xs text-gray-400 mb-0.5">{fieldLabel(name)}</p>
      <p className={cn('text-sm font-medium truncate', empty ? 'text-gray-300' : 'text-gray-800')} title={empty ? undefined : shown}>
        {shown}
      </p>
      {warn && (
        <p className={cn('text-xs font-semibold mt-0.5 flex items-center gap-1', warn.cls)}>
          <AlertTriangle className="h-3 w-3" /> {warn.text}
        </p>
      )}
    </div>
  )
}

function DocTile({ item, onOpen }) {
  const { doc, label, required, type } = item
  const reqText = required ? 'Required' : 'Optional'

  if (!doc) {
    return (
      <div className="min-w-0">
        <div
          className={cn(
            'aspect-[4/3] rounded-lg border-2 border-dashed flex flex-col items-center justify-center gap-1',
            required ? 'border-amber-300 bg-amber-50/40 text-amber-600' : 'border-gray-200 text-gray-300'
          )}
        >
          <Camera className="h-5 w-5" />
          <span className="text-xs font-medium">Not sent</span>
        </div>
        <p className="mt-1.5 text-xs font-medium text-gray-800 truncate">{label}</p>
        <p className="text-[11px] text-gray-400">{reqText}</p>
      </div>
    )
  }

  const pdf = isPdfDoc(doc)
  return (
    <div className="min-w-0">
      <button
        type="button"
        onClick={() => onOpen({ ...doc, type })}
        className={cn(
          'group block w-full aspect-[4/3] rounded-lg border overflow-hidden bg-gray-50 focus:outline-none focus:ring-2 focus:ring-orange-400',
          doc.status === 'rejected' ? 'border-red-300' : 'border-gray-200 hover:border-orange-400'
        )}
        title={`Open ${label}`}
      >
        {doc.fileUrl && !pdf ? (
          <img src={doc.fileUrl} alt={label} loading="lazy" className="h-full w-full object-cover group-hover:opacity-90" />
        ) : (
          <span className="h-full w-full flex flex-col items-center justify-center gap-1 text-orange-500">
            <FileText className="h-7 w-7" />
            <span className="text-[11px] font-semibold">PDF</span>
          </span>
        )}
      </button>
      <div className="mt-1.5 flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs font-medium text-gray-800 truncate" title={label}>{label}</p>
          <p className="text-[11px] text-gray-400">{reqText}</p>
        </div>
        <StatusBadge status={doc.status} />
      </div>
      {doc.status === 'rejected' && doc.rejectionReason && (
        <p className="text-[11px] text-red-500 mt-0.5 line-clamp-2" title={doc.rejectionReason}>
          {doc.rejectionReason}
        </p>
      )}
    </div>
  )
}

function SectionRejectModal({ section, loading, onClose, onSubmit }) {
  return (
    <Modal open={!!section} onClose={onClose} title={section ? `Reject: ${section.label}` : ''} size="sm">
      {/* Keyed so the form resets for each section. */}
      {section && <RejectForm key={section.key} section={section} loading={loading} onClose={onClose} onSubmit={onSubmit} />}
    </Modal>
  )
}

function RejectForm({ section, loading, onClose, onSubmit }) {
  const [reason, setReason] = useState('')
  const [wrong, setWrong] = useState([])
  const sent = (section.docs || []).filter((d) => d.doc)
  const chips = QUICK_REASONS[section.key] || []

  const addChip = (c) =>
    setReason((r) => (r.includes(c) ? r : r.trim() ? `${r.trim().replace(/[.;]$/, '')}. ${c}` : c))
  const toggle = (t) => setWrong((w) => (w.includes(t) ? w.filter((x) => x !== t) : [...w, t]))

  return (
    <div className="space-y-3">
      <p className="text-sm text-gray-600">The driver gets this note and is asked to fix this part.</p>
      {chips.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {chips.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => addChip(c)}
              className={cn(
                'px-2.5 py-1 rounded-full border text-xs transition-colors',
                reason.includes(c)
                  ? 'border-orange-500 bg-orange-50 text-orange-700'
                  : 'border-gray-200 text-gray-600 hover:border-orange-300 hover:text-orange-600'
              )}
            >
              {c}
            </button>
          ))}
        </div>
      )}
      <Textarea
        label="Reason (required)"
        placeholder="What should the driver fix?"
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        autoFocus
      />
      {sent.length > 0 && (
        <div>
          <p className="text-xs font-medium text-gray-700 mb-1.5">Which files are wrong? (optional)</p>
          <div className="space-y-1">
            {sent.map((d) => (
              <label key={d.type} className="flex items-center gap-2 text-sm text-gray-700 cursor-pointer">
                <input
                  type="checkbox"
                  className="h-4 w-4 rounded border-gray-300 text-orange-600 focus:ring-orange-400"
                  checked={wrong.includes(d.type)}
                  onChange={() => toggle(d.type)}
                />
                {d.label}
                {d.doc.status !== 'pending' && <StatusBadge status={d.doc.status} />}
              </label>
            ))}
          </div>
        </div>
      )}
      <div className="flex gap-3 pt-1">
        <Button variant="secondary" className="flex-1" onClick={onClose} disabled={loading}>Cancel</Button>
        <Button
          variant="danger"
          className="flex-1"
          disabled={!reason.trim()}
          loading={loading}
          onClick={() => onSubmit({ action: 'reject', reason: reason.trim(), docTypes: wrong })}
        >
          Reject section
        </Button>
      </div>
    </div>
  )
}
