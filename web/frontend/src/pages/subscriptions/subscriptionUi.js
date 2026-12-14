// Small shared helpers for the subscription pages.

export const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

export const PURPOSE_LABELS = {
  school: 'School',
  work: 'Work',
  hospital: 'Hospital',
  other: 'Other',
}

export const LEVEL_VARIANTS = {
  basic: 'default',
  gold: 'warning',
  platinum: 'info',
  diamond: 'purple',
}

export const REASON_LABELS = {
  sick: 'Sick',
  leave: 'Leave',
  personal: 'Personal',
  vehicle: 'Vehicle issue',
  vehicle_issue: 'Vehicle issue',
  emergency: 'Emergency',
  other: 'Other',
}

export function riderOf(sub) {
  return sub?.riderName || sub?.childName || ''
}

export function daysText(days) {
  if (!Array.isArray(days) || !days.length) return '-'
  const sorted = [...days].sort((a, b) => a - b)
  if (sorted.length === 7) return 'Every day'
  if (sorted.join(',') === '1,2,3,4,5') return 'Mon - Fri'
  if (sorted.join(',') === '0,1,2,3,4,5') return 'Sun - Fri'
  return sorted.map((d) => DAY_LABELS[d]).join(', ')
}

// Driver doc populated with userId{name,phone}.
export function driverName(d) {
  return d?.userId?.name || d?.name || 'Driver'
}

export function idOf(d) {
  if (!d) return null
  return String(d._id || d.driverId || d)
}

// "YYYY-MM-DD" in Nepal time, offset by whole days.
export function nepalDate(offsetDays = 0) {
  const d = new Date(Date.now() + offsetDays * 86400000)
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kathmandu', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(d)
}
