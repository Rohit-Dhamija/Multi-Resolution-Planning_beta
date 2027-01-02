import { useLayoutEffect, useRef } from 'react'
import {
  dayZoomRange,
  loadDayZoom,
  loadPlanZoom,
  planZoomRange,
  rememberDayZoom,
  rememberPlanZoom,
} from './portable.ts'
import type { Page } from './workspace.ts'

// A wheel over a side margin still points at a particular paper. In the gaps
// pin the beginning of the next paper rather than the whole history section.
function planAnchor(root: HTMLElement, target: Element, y?: number) {
  const section = target.closest('.toolbar, .timeline-nav, .chart-caption, .spread, .card')
  if (section || y === undefined) return section
  for (const card of root.querySelectorAll('.card')) {
    if (card.getBoundingClientRect().bottom >= y) return card
  }
}

export function usePageZoom(page: Page, docked: boolean) {
  const content = useRef<HTMLDivElement>(null)
  const scales = useRef<Partial<Record<Page, number>>>({})
  useLayoutEffect(() => {
    const root = content.current
    if (docked || !root) return
    const main = root.closest('main')!
    const day = page === 'daily'
    const surface = day ? root : main
    const property = day ? '--day-scale' : '--plan-scale'
    const { min, max } = day ? dayZoomRange : planZoomRange
    let zoom = scales.current[page] ?? (day ? loadDayZoom() : loadPlanZoom(page))
    root.style.setProperty(property, String(zoom / 100))

    function change(next: number, event: WheelEvent | KeyboardEvent) {
      if (zoom === next || !root) return
      const target = event.target instanceof Element ? event.target : root
      const y = 'clientY' in event ? event.clientY : undefined
      const anchor = day ? target.closest('.task-line, .recent-day, .card') : planAnchor(root, target, y)
      const before = anchor?.getBoundingClientRect()
      // Day keeps the same row top. A plan can be many screens tall, so keep
      // the pointer's relative position within its section as the paper reflows.
      const fraction =
        !day && before?.height && y !== undefined
          ? Math.max(0, Math.min(1, (y - before.top) / before.height))
          : 0
      zoom = scales.current[page] = next
      root.style.setProperty(property, String(next / 100))
      if (anchor && before) {
        const after = anchor.getBoundingClientRect()
        const scroller = anchor.closest('.chart-expanded') ?? main
        scroller.scrollTop += after.top - before.top + fraction * (after.height - before.height)
      }
      if (day) rememberDayZoom(next)
      else rememberPlanZoom(page, next)
    }
    function blocked(e: WheelEvent | KeyboardEvent) {
      if (e.defaultPrevented || document.querySelector('dialog[open]')) return true
      return (
        !day &&
        e.target instanceof Element &&
        e.target.closest('.source-area, input, textarea, [contenteditable]')
      )
    }
    function dragging() {
      return !day && root?.querySelector('.timeline-scroll button:active')
    }
    function wheel(e: WheelEvent) {
      if (!e.ctrlKey || blocked(e)) return
      if (
        !day &&
        e.target instanceof Element &&
        e.target.closest('.timeline-scroll, .reader-strip, .review-alert, .save-error')
      )
        return
      e.preventDefault()
      if (!e.deltaY || (!day && e.buttons) || dragging()) return
      const delta = e.deltaY * (e.deltaMode === 1 ? 24 : e.deltaMode === 2 ? main.clientHeight : 1)
      const step = Math.max(1, Math.min(10, Math.round(Math.abs(delta) / 20)))
      change(Math.max(min, Math.min(max, zoom - Math.sign(delta) * step)), e)
    }
    function reset(e: KeyboardEvent) {
      if (
        e.key !== '0' ||
        !(e.ctrlKey || e.metaKey) ||
        e.shiftKey ||
        e.altKey ||
        e.isComposing ||
        blocked(e) ||
        dragging()
      )
        return
      e.preventDefault()
      change(100, e)
    }
    surface.addEventListener('wheel', wheel, { passive: false })
    window.addEventListener('keydown', reset)
    return () => {
      root.style.removeProperty(property)
      surface.removeEventListener('wheel', wheel)
      window.removeEventListener('keydown', reset)
    }
  }, [page, docked])
  return content
}
