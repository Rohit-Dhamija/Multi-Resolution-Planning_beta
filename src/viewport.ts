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

// One full paper width shows up to five years. Extensions keep the same
// month spacing and pan; hiding years fits the remaining calendar afresh.
export function axisScale(axis: Axis, units: number, zoom: number) {
  const pages = axis?.unit === 'month' ? Math.max(1, units / (5 * 12)) : 1
  return pages * (zoom / 100)
}

export function visibleHeaders(chart: Chart, { first, last }: Bounds): Chart['headers'] {
  if (!chart.headers.length)
    return [Array.from({ length: last - first + 1 }, (_, i) => ({ label: String(first + i), span: 1 }))]
  if (first === chart.first && last === chart.last) return chart.headers
  return chart.headers.map((row) => {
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
