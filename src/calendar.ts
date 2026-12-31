// Planning dates are local calendar labels, never timestamps. Noon avoids DST midnight gaps.
export const pad = (n: number) => String(n).padStart(2, '0')
export const iso = (d = new Date()) =>
  `${String(d.getFullYear()).padStart(4, '0')}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
// Only fresh views are floored to release day. Never shift imported or chosen dates.
export const planningDate = (today = iso()) => (today < '2027-01-01' ? '2027-01-01' : today)
export const dayOf = (key: string) => new Date(`${key}T12:00:00`)
export const validDay = (key: string) =>
  key >= '0001-01-01' && /^\d{4}-\d\d-\d\d$/.test(key) && iso(dayOf(key)) === key
export const monthOf = (key: string) => key.slice(0, 7)
export function shiftDay(key: string, offset: number) {
  const d = dayOf(key)
  d.setDate(d.getDate() + offset)
  return iso(d)
}
export function shiftMonth(key: string, offset: number) {
  const d = dayOf(`${monthOf(key)}-01`)
  d.setMonth(d.getMonth() + offset)
  return monthOf(iso(d))
}
export function daysIn(month: string) {
  const d = dayOf(`${month}-01`)
  d.setMonth(d.getMonth() + 1, 0) // Includes December 9999 without parsing a five-digit year.
  return d.getDate()
}
export function monthGap(a: string, b: string) {
  const [ay, am] = a.split('-').map(Number)
  const [by, bm] = b.split('-').map(Number)
  return (by - ay) * 12 + bm - am
}
export const dateLabel = (key: string, options: Intl.DateTimeFormatOptions = { dateStyle: 'long' }) =>
  dayOf(key.length === 7 ? key + '-01' : key).toLocaleDateString('en-US', options)
export const monthLabel = (key: string) => dateLabel(key, { month: 'long', year: 'numeric' })
export const shortMonth = (key: string) => dateLabel(key, { month: 'short', year: 'numeric' })
export const shortDate = (key: string) => dateLabel(key, { month: 'short', day: 'numeric', year: 'numeric' })
export const longDate = (key: string) =>
  dateLabel(key, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })
export const weekday = (key: string) => dateLabel(key, { weekday: 'short' })
export type ReviewCadence = 'daily' | 'twiceMonthly' | 'monthly' | 'quarterly' | 'sixMonths'
// Anchor to the original choice: a Jan 31 review can move to Feb 28, then back to Mar 31.
export function nextReview(anchor: string, cadence: ReviewCadence, today: string) {
  if (cadence === 'daily') return shiftDay(today, 1)
  if (cadence === 'twiceMonthly')
    return today.slice(8) < '15' ? `${monthOf(today)}-15` : `${shiftMonth(today, 1)}-01`
  const stride = { monthly: 1, quarterly: 3, sixMonths: 6 }[cadence]
  const gap = Math.max(0, monthGap(anchor, today))
  const next = (offset: number) => {
    const month = shiftMonth(anchor, offset)
    return `${month}-${pad(Math.min(Number(anchor.slice(8)), daysIn(month)))}`
  }
  const aligned = gap - (gap % stride)
  const candidate = next(aligned)
  return candidate > today ? candidate : next(aligned + stride)
}
export function calendarDays(month: string) {
  const first = `${month}-01`
  const offset = (dayOf(first).getDay() + 6) % 7
  return Array.from({ length: 42 }, (_, i) => shiftDay(first, i - offset))
}
