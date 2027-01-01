import type { Axis } from './horizons.ts'
import type { Bar, Chart } from './tex.ts'
import type { PlanGroup } from './workspace.ts'

// Trims count hidden slots, not new slot numbers. The original chart always
// owns the calendar, commands, and object identities used for editing.
export type Viewport = { start: number; end: number; zoom: number }
export type Bounds = Pick<Chart, 'first' | 'last'>
export const minZoom = 25
export const maxZoom = 400
export const fullView: Viewport = { start: 0, end: 0, zoom: 100 }
export function clampZoom(zoom: number) {
  return Number.isFinite(zoom) ? Math.min(maxZoom, Math.max(minZoom, Math.round(zoom))) : 100
}

export function chartView(chart: Bounds, axis: Axis, saved = fullView) {
  const { start, end } = saved
  const canTrim =
    axis?.unit === 'month' &&
    start >= 0 &&
    end >= 0 &&
    start % 12 === 0 &&
    end % 12 === 0 &&
    start + end <= chart.last - chart.first
  const viewport = { start: canTrim ? start : 0, end: canTrim ? end : 0, zoom: clampZoom(saved.zoom) }
  const bounds = { first: chart.first + viewport.start, last: chart.last - viewport.end }
  return { viewport, bounds, units: bounds.last - bounds.first + 1 }
}

// Open only the hidden years needed for a new entry. The caller supplies
// the normalized view and the chart after any extension of the source.
export function revealInterval(viewport: Viewport, chart: Bounds, start: number, end = start): Viewport {
  const wholeYears = (slots: number) => Math.max(0, Math.floor(slots / 12) * 12)
  return {
    ...viewport,
    start: Math.min(viewport.start, wholeYears(start - chart.first)),
    end: Math.min(viewport.end, wholeYears(chart.last - end)),
  }
}

export function revealLastYear(viewport: Viewport): Viewport | undefined {
  if (viewport.end >= 12) return { ...viewport, end: viewport.end - 12 }
}

// A milestone marks the end of its slot. Today starts its slot, so the
// first visible day or month sits on the left border, not one unit in.
export function guideBoundary({ slot, today }: { slot: number; today?: boolean }, first: number) {
  return slot - first + (today ? 0 : 1)
}

// One full paper width shows up to five years. Extensions keep the same
// month spacing and pan; hiding years fits the remaining calendar afresh.
export function axisScale(axis: Axis, units: number, zoom: number) {
  const pages = axis?.unit === 'month' ? Math.max(1, units / (5 * 12)) : 1
  return pages * (zoom / 100)
}

export function visibleHeaders(chart: Chart, { first, last }: Bounds, axis?: Axis): Chart['headers'] {
  if (!chart.headers.length)
    return [Array.from({ length: last - first + 1 }, (_, i) => ({ label: String(first + i), span: 1 }))]
  // Only a recognized month calendar has a redundant numeric third row.
  const headers = axis?.unit === 'month' ? chart.headers.filter((_, i) => i !== 2) : chart.headers
  if (first === chart.first && last === chart.last) return headers
  return headers.map((row) => {
    const visible: typeof row = []
    let slot = chart.first
    for (const cell of row) {
      if (slot > last) break
      const span = Math.min(last - slot + 1, cell.span) - Math.max(0, first - slot)
      if (span > 0) visible.push({ label: cell.label, span })
      slot += cell.span
    }
    return visible
  })
}

export function visibleInterval(
  { start, end, progress }: Pick<Bar, 'start' | 'end' | 'progress'>,
  { first, last }: Bounds,
) {
  const left = Math.max(start, first)
  const width = Math.min(end, last) - left + 1
  if (width <= 0) return null
  const units = last - first + 1
  // Progress is measured along the *whole* interval. A cut through an 80%
  // bar may show all blue, all gray, or a different fraction in between.
  const completed = progress === undefined ? undefined : ((end - start + 1) * progress) / 100 - (left - start)
  return {
    left: (left - first) / units,
    width: width / units,
    progress: completed === undefined ? undefined : Math.max(0, Math.min(1, completed / width)),
  }
}

// A source draft can temporarily have fewer rows than the applied plan.
// Render every available row exactly once, retaining even empty groups.
export function rowSections(count: number, groups: PlanGroup[] = []) {
  const ungrouped = new Set(Array.from({ length: count }, (_, i) => i))
  const sections = groups.map((group) => ({ group, rows: group.rows.filter((i) => ungrouped.delete(i)) }))
  return [{ group: undefined, rows: [...ungrouped] }, ...sections]
}

// Reorder operations swap *source* neighbors. Check both sides before
// dropping hidden rows or groups so an arrow can never swap with unseen work.
export function timelineSections(chart: Chart, { first, last }: Bounds, groups?: PlanGroup[]) {
  const trimmed = first !== chart.first || last !== chart.last
  const visible = chart.rows.map((row) => {
    if (!trimmed) return row
    const bars = row.filter((b) => b.start <= last && b.end >= first)
    return bars.length ? bars : undefined
  })
  const sections = rowSections(chart.rows.length, groups).map(({ group, rows }) => {
    const items = rows.flatMap((index, j) => {
      const bars = visible[index]
      return bars ? [{ index, bars, first: !visible[rows[j - 1]], last: !visible[rows[j + 1]] }] : []
    })
    // A deliberately empty group must still offer its add and edit buttons.
    if (trimmed && group?.rows.length && !items.length) return
    return { group, rows: items }
  })
  return sections.flatMap((section, i) =>
    section ? [{ ...section, first: !sections[i - 1]?.group, last: !sections[i + 1] }] : [],
  )
}
