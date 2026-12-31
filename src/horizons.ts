import {
  dateLabel,
  daysIn,
  monthGap,
  monthOf,
  pad,
  shiftMonth,
  shortMonth,
  validDay,
  weekday,
} from './calendar.ts'
import {
  appendChartSlots,
  canExtendHeaders,
  escapeTex,
  maxSlots,
  parseTex,
  setToday,
  type Chart,
} from './tex.ts'

export const layers = ['vision', 'projects', 'monthly'] as const
export type Layer = (typeof layers)[number]
export const titles = {
  vision: 'Long-term vision',
  projects: 'Short-term projects',
  monthly: 'Monthly plan',
  daily: 'Day plan',
}
export const prompts = {
  vision: 'What would you like to be working toward over the next few years?',
  projects: 'What projects or milestones will take you there?',
  monthly: 'What will you work on this month, and when?',
}

export const monthLimit = (start: string) => Math.min(maxSlots, monthGap(start, '9999-12') + 1)
const rangeCaption = (start: string, slots: number) =>
  `${shortMonth(start)} -- ${shortMonth(shiftMonth(start, slots - 1))}`

function groupHeaders(values: string[]) {
  const cells: Chart['headers'][number] = []
  for (const label of values) {
    const previous = cells.at(-1)
    if (previous?.label === label) previous.span++
    else cells.push({ label, span: 1 })
  }
  return cells
}
function calendarHeaders(month: string) {
  const n = daysIn(month)
  const days = Array.from({ length: n }, (_, i) => i + 1)
  return [
    groupHeaders(
      days.map((d) => {
        const first = Math.floor((d - 1) / 7) * 7 + 1
        return first === n ? String(first) : `${first}-${Math.min(first + 6, n)}`
      }),
    ),
    groupHeaders(days.map(String)),
    groupHeaders(days.map((d) => `\\tiny ${weekday(`${month}-${pad(d)}`)}`)),
  ]
}
function yearHeaders(start: string, count: number) {
  const months = Array.from({ length: count }, (_, i) => shiftMonth(start, i))
  const years = groupHeaders(months.map((m) => m.slice(0, 4)))
  const quarters = groupHeaders(months.map((m) => `Q${Math.ceil(Number(m.slice(5)) / 3)}`))
  return [years, quarters, groupHeaders(months.map((m) => String(Number(m.slice(5)))))]
}
export function template(
  layer: Layer,
  start: string,
  count: number,
  now: string,
  item?: { name: string; start: number; end: number },
) {
  const monthly = layer === 'monthly'
  if (!validDay(`${start}-01`)) throw Error('Use a valid start month.')
  const slots = monthly ? daysIn(start) : count
  if (!Number.isInteger(slots) || slots < 1 || (!monthly && slots > monthLimit(start)))
    throw Error('Use 1 to 10,000 slots ending by December 9999.')
  const current = slotOnChart({ unit: monthly ? 'day' : 'month', start }, now, { first: 1, last: slots })
  const headers = monthly ? calendarHeaders(start) : yearHeaders(start, count)
  const caption = monthly ? dateLabel(start, { month: 'long', year: 'numeric' }) : rangeCaption(start, slots)
  return [
    '\\documentclass{article}',
    '\\usepackage{graphicx}',
    '\\usepackage{pgfgantt}',
    '\\begin{document}',
    '\\begin{figure}[htbp]',
    '\\centering',
    '\\resizebox{\\linewidth}{!}{%',
    '\\begin{ganttchart}[',
    ...(current !== null ? [`  today=${current},`] : []),
    '  today rule/.style={draw=blue, thick},',
    '  today label={TODAY}, today label font=\\small\\bfseries\\color{blue},',
    // A chart-level zero makes unset bars entirely gray without writing a
    // percentage on each activity. Local progress reveals the completed fill.
    '  vgrid, hgrid, bar height=0.6, progress=0, progress label text={},',
    '  bar/.append style={fill=blue!20}, bar incomplete/.append style={fill=gray!75},',
    `  x unit=${monthly ? '0.65' : '0.45'}cm, y unit chart=0.65cm`,
    `]{1}{${slots}}`,
    ...headers.map(
      (row) => row.map(({ label, span }) => `\\gantttitle{${label}}{${span}}`).join('\n') + ' \\\\',
    ),
    '% Plan',
    ...(item ? [`\\ganttbar{${escapeTex(item.name)}}{${item.start}}{${item.end}}`] : []),
    '\\end{ganttchart}%',
    '}',
    `\\caption{${caption}}`,
    '\\end{figure}',
    '\\end{document}',
    '',
  ].join('\n')
}

// Only attach calendar dates where the chart supplies enough evidence. Other charts
// remain editable in their original slot numbers, with no guessed time scale.
export type Axis = { unit: 'day' | 'month'; start: string } | null
export function axisFor(layer: Layer, chart: Chart, calendarMonth?: string): Axis {
  const { first, last, headers, caption } = chart
  if (first !== 1) return null
  if (layer === 'monthly') {
    const match =
      /\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+(?:\d{1,2}[, ]+)?(\d{4})\b/i.exec(caption)
    // Generated monthly pages have an explicit calendar identity. Their captions
    // can be edited freely without losing navigation, even across a restart.
    let start = calendarMonth
    if (!start && match) {
      const idx = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ').indexOf(match[1].toLowerCase())
      start = `${match[2]}-${pad(idx + 1)}`
    }
    if (start) {
      if (
        daysIn(start) === last &&
        headers[1]?.length === last &&
        headers[1].every((h, i) => h.label === String(i + 1) && h.span === 1)
      )
        return { unit: 'day', start }
    }
    return null
  }
  return monthAxis(chart)
}

function monthAxis({ first, last, headers }: Chart): Axis {
  if (first !== 1) return null
  const year = headers[0]?.[0]
  const quarter = headers[1]?.[0]
  if (!year || !/^\d{4}$/.test(year.label) || !quarter || !/^Q[1-4]$/.test(quarter.label)) return null
  const q = Number(quarter.label[1])
  const m = Number(headers[2]?.[0]?.label) || (quarter.span === 3 ? q * 3 - 2 : 0)
  if (m < 1 || m > 12 || Math.ceil(m / 3) !== q) return null
  const start = `${year.label}-${pad(m)}`
  if (!validDay(`${start}-01`) || last > monthLimit(start)) return null
  const months = Array.from({ length: last }, (_, i) => shiftMonth(start, i))
  for (let row = 0; row <= (headers[2] ? 2 : 1); row++) {
    let offset = 0
    for (const h of headers[row]) {
      for (let i = 0; i < h.span; i++) {
        const month = months[offset++]
        if (!month) return null
        const n = Number(month.slice(5))
        if (h.label !== [month.slice(0, 4), `Q${Math.ceil(n / 3)}`, String(n)][row]) return null
      }
    }
    if (offset !== last) return null
  }
  return { unit: 'month', start }
}
export function extensionHint(chart: Chart, axis: Axis) {
  if (axis?.unit !== 'month' || chart.headers.length > 3 || !canExtendHeaders(chart))
    return 'To extend this custom chart, edit its final slot and headings in LaTeX.'
  if (chart.last >= monthLimit(axis.start))
    return chart.last === maxSlots
      ? 'This plan spans all 10,000 supported slots.'
      : 'This plan ends in December 9999, the last supported month.'
}

// Only a new long-term activity follows its start for twelve inclusive months.
// Existing intervals and custom slot axes have no inferred duration.
export function intervalBounds(chart: Chart, axis: Axis, start: number, newActivity?: Layer) {
  const limit = axis?.unit === 'month' && !extensionHint(chart, axis) ? monthLimit(axis.start) : chart.last
  const autoEnd = newActivity === 'vision' && axis?.unit === 'month' ? Math.min(start + 11, limit) : undefined
  return { limit, autoEnd }
}

// Default action: add one year. An interval can also request an exact later end.
export function extendMonths(chart: Chart, last?: number) {
  const axis = monthAxis(chart)
  const hint = extensionHint(chart, axis)
  if (!axis || hint) throw Error(hint)
  const limit = monthLimit(axis.start)
  const end = last ?? Math.min(chart.last + 12, limit)
  if (!Number.isInteger(end) || end <= chart.last || end > limit)
    throw Error(
      `Choose an end after ${slotLabel(axis, chart.last)} and no later than ${slotLabel(axis, limit)}.`,
    )
  const added = yearHeaders(shiftMonth(axis.start, chart.last), end - chart.last)
  return appendChartSlots(chart, end, added.slice(0, chart.headers.length), {
    previous: rangeCaption(axis.start, chart.last),
    next: rangeCaption(axis.start, end),
  })
}

export function slotKey(axis: Axis, slot: number) {
  return axis
    ? axis.unit === 'day'
      ? `${axis.start}-${pad(slot)}`
      : shiftMonth(axis.start, slot - 1)
    : String(slot)
}
export function slotLabel(axis: Axis, slot: number) {
  if (!axis) return `Slot ${slot}`
  const key = slotKey(axis, slot)
  return axis.unit === 'month' ? shortMonth(key) : dateLabel(key, { month: 'short', day: 'numeric' })
}
export function currentSlot(axis: Axis, now: string) {
  if (!axis) return null
  if (axis.unit === 'month') return monthGap(axis.start, now) + 1
  return monthOf(now) === axis.start ? Number(now.slice(8)) : null
}

// Never clamp a date outside the calendar to its first or last slot. Unlike
// a new activity's suggested start, the Today line must not use a fallback.
export function slotOnChart(axis: Axis, date: string, { first, last }: Pick<Chart, 'first' | 'last'>) {
  const n = currentSlot(axis, date)
  return n !== null && n >= first && n <= last ? n : null
}

// Only callers opting into the clock use this projection. A non-calendar
// chart's slot numbers carry no date information, even if it has a marker.
export function liveSource(layer: Layer, source: string, now: string, calendarMonth?: string): string {
  const chart = parseTex(source)
  const axis = axisFor(layer, chart, calendarMonth)
  if (!axis) return source
  return setToday(chart, slotOnChart(axis, now, chart))
}
