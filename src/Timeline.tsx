import {
  Fragment,
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
  type RefObject,
} from 'react'
import { flushSync } from 'react-dom'
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  GripVertical,
  ListPlus,
  Minus,
  MousePointerClick,
  MoveHorizontal,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react'
import { groupPaint } from './groupColors.ts'
import { slotLabel, type Axis } from './horizons.ts'
import { defaultSeparatorColor, type Bar, type Chart, type Rule } from './tex.ts'
import { IconButton } from './ui.tsx'
import type { PlanGroup } from './workspace.ts'
import {
  axisScale,
  chartView,
  clampZoom,
  fullView,
  guideBoundary,
  maxZoom,
  minZoom,
  rowSections,
  timelineSections,
  visibleHeaders,
  visibleInterval,
  type Bounds,
  type Viewport,
} from './viewport.ts'
import './timelineFit.css'
import './chartPaper.css'

export type Operations = {
  editBar: (b: Bar) => void
  editDivider: (b: Bar) => void
  editRule: (r: Rule) => void
  place: (b: Bar, start: number, end: number) => void
  placeRule: (rule: Rule, slot: number) => void
  move: (row: number, dir: -1 | 1) => void
  swap: (row: number, target: number) => void
  append: (b: Bar) => void
  remove: (b: Bar) => void
  today: () => void
  toggleGroup?: (id: string) => void
  moveGroup?: (id: string, dir: -1 | 1) => void
  editGroup?: (id: string) => void
  addInGroup?: (id: string) => void
}
export type ViewData = { chart: Chart; axis: Axis; ops?: Operations; groups?: PlanGroup[] }
type TimelineProps = ViewData & {
  onExtend?: () => void
  scrollToEnd?: number
  showMilestones?: boolean
  viewport?: Viewport
  saveViewport?: (vp: Viewport) => void
}
type Figure = ViewData & { bounds: Bounds; units: number }
const pct = (n: number) => `${n * 100}%`

// Only allowlisted names reach CSS. The screen paper can substitute legible
// inks for rules and text; authored fills and light printing keep their colors.
const inks = new Map(
  Object.entries({
    black: '#151515',
    blue: '#0000ff',
    brown: '#804000',
    cyan: '#00bfc4',
    darkgray: '#404040',
    gray: '#808080',
    green: '#008a00',
    lightgray: '#bfbfbf',
    lime: '#bfff00',
    magenta: '#ec008c',
    olive: '#808000',
    orange: '#ff8000',
    pink: '#ffbfbf',
    purple: '#bf0040',
    red: '#ff0000',
    teal: '#008080',
    violet: '#800080',
    white: '#ffffff',
    yellow: '#ffff00',
  }),
)
const textInks = new Map(
  Object.entries({
    red: '#d71525',
    magenta: '#c40068',
    green: '#008300',
    orange: '#a54900',
    cyan: '#006b73',
    yellow: '#795500',
    lime: '#475f00',
    olive: '#606000',
    gray: '#595959',
    lightgray: '#595959',
    pink: '#a7396a',
    white: '#151515',
  }),
)
function ink(name?: string, text = false) {
  const key = name?.toLowerCase() ?? ''
  const light = (text ? textInks.get(key) : undefined) ?? inks.get(key)
  return light && `var(--figure-ink-${key}, ${light})`
}
function fill(name?: string) {
  const mix = /^([a-z]+)!(\d{1,2}|100)$/i.exec(name ?? '')
  if (!mix) return inks.get(name?.toLowerCase() ?? '')
  const base = inks.get(mix[1].toLowerCase())
  if (!base) return
  const channels = [1, 3, 5].map((i) => {
    const channel = parseInt(base.slice(i, i + 2), 16)
    return Math.round(255 - ((255 - channel) * Number(mix[2])) / 100)
  })
  return `rgb(${channels.join(', ')})`
}

// Reapply simple, local color spans and math scripts only when the text
// matches the parser's projection. Unrecognized labels stay plain React text.
function formatted({ label, rawLabel }: Pick<Bar, 'label' | 'rawLabel'>) {
  if (!/\\(?:text)?color|\$/.test(rawLabel)) return label
  const tokens =
    /\\(?:text)?color\s*\{([a-zA-Z]+)\}\s*\{((?:\\.|[^\\{}]|\{[^{}]*\})*)\}|\$[a-zA-Z0-9]+(?:[_^](?:\w|\{\w+\}))?\$/g
  const plain = (s: string) => s.replace(/\\([&%$#_{}])|[${}]/g, (_, symbol) => symbol ?? '')
  const parts: ReactNode[] = []
  let cursor = 0,
    projection = ''
  for (const match of rawLabel.matchAll(tokens)) {
    const prefix = plain(rawLabel.slice(cursor, match.index))
    const token = match[2] ?? match[0]
    const text = plain(token)
    const math = /^\$[\s\S]*\$$/.test(token) && /^(\w+?)(?:([_^])(\w+))?$/.exec(text)
    projection += prefix + text
    parts.push(
      prefix,
      <span key={match.index} style={{ color: ink(match[1], true) }}>
        {math ? (
          <i>
            {math[1]}
            {math[2] === '_' ? <sub>{math[3]}</sub> : math[2] === '^' ? <sup>{math[3]}</sup> : null}
          </i>
        ) : (
          text
        )}
      </span>,
    )
    cursor = match.index + match[0].length
  }
  const suffix = plain(rawLabel.slice(cursor))
  if (!parts.length || (projection + suffix).replace(/\s+/g, ' ').trim() !== label) return label
  return [...parts, suffix]
}
function rowTitle(row: Bar[], name: string) {
  const labels = new Map(row.filter((b) => b.label).map((b) => [b.label, b]))
  return labels.size
    ? Array.from(labels.values(), (bar, i) => (
        <Fragment key={i}>
          {i > 0 && ' · '}
          {formatted(bar)}
        </Fragment>
      ))
    : name
}
function range(axis: Axis, b: Pick<Bar, 'start' | 'end'>) {
  return b.start === b.end
    ? slotLabel(axis, b.start)
    : `${slotLabel(axis, b.start)} – ${slotLabel(axis, b.end)}`
}
function rowName(row: Bar[]) {
  return (
    [...new Set(row.map((b) => b.label).filter(Boolean))].join(' · ') ||
    (row[0]?.separator ? 'Divider' : 'Untitled interval')
  )
}
// Imported LaTeX may put overlapping intervals on the same row. Show all of
// them without one completely hiding the hit target for another.
function lanesFor(row: Bar[]) {
  const lanes: Bar[][] = []
  for (const bar of row) {
    const lane = lanes.find((group) => group.every((b) => bar.end < b.start || bar.start > b.end))
    if (lane) lane.push(bar)
    else lanes.push([bar])
  }
  return lanes
}
// DOMRects and pointer coordinates include the overview zoom. Scroll offsets
// and CSS lengths don't. Older browsers lack the cumulative zoom property.
function cssScale(el: HTMLElement) {
  return el.currentCSSZoom || Number(getComputedStyle(el).getPropertyValue('--plan-scale')) || 1
}
function useChartTip() {
  const [tip, show] = useState<CSSProperties | null>(null)
  const visible = tip !== null
  useEffect(() => {
    if (!visible) return
    const dismiss = () => show(null)
    // Keyboard focus may have just scrolled the chart into view below the examples.
    // The tip already uses that new position; dismiss it only on subsequent scrolls.
    const frame = requestAnimationFrame(() => window.addEventListener('scroll', dismiss, true))
    window.addEventListener('resize', dismiss)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('scroll', dismiss, true)
      window.removeEventListener('resize', dismiss)
    }
  }, [visible])
  function tooltip(target: HTMLElement, x?: number) {
    const r = target.getBoundingClientRect()
    show({
      // A fixed tip is placed and clamped in viewport pixels, not paper pixels.
      zoom: 1 / cssScale(target),
      left: Math.max(12, Math.min(innerWidth - 248, (x ?? r.left + r.width / 2) - 118)),
      ...(r.top > 108 ? { bottom: innerHeight - r.top + 8 } : { top: r.bottom + 8 }),
    })
  }
  return { tip, show, tooltip }
}
function Mark({ bounds, units, axis, ops, bar, label }: { bar: Bar; label: string } & Figure) {
  const [span, preview] = useState<[number, number] | null>(null)
  const { tip, show, tooltip } = useChartTip()
  const drag = useRef<{
    x: number
    step: number
    what: string
    pointer: number
    row: HTMLElement
    controller: AbortController
    result?: [number, number]
    vertical?: boolean
    target?: HTMLElement
  } | null>(null)
  const dragged = useRef(false)
  const [start, end] = span ?? [bar.start, bar.end]
  const dates = range(axis, { start, end })
  const value = dates + (bar.progress !== undefined ? ` · ${bar.progress}%` : '')
  const name = bar.label || label
  function down(e: PointerEvent<HTMLButtonElement>) {
    if (!ops || !e.isPrimary || e.button !== 0 || drag.current) return
    const controller = new AbortController()
    dragged.current = false
    drag.current = {
      x: e.clientX,
      step: e.currentTarget.parentElement!.getBoundingClientRect().width / units,
      what: (e.target as HTMLElement).dataset.handle ?? 'move',
      pointer: e.pointerId,
      row: e.currentTarget.closest<HTMLElement>('[data-chart-row]')!,
      controller,
    }
    e.currentTarget.setPointerCapture(e.pointerId)
    window.addEventListener(
      'keydown',
      (event) => {
        if (event.key !== 'Escape') return
        event.preventDefault()
        finish(false)
      },
      { capture: true, signal: controller.signal },
    )
    window.addEventListener('blur', () => finish(false), { signal: controller.signal })
  }
  useLayoutEffect(() => () => finish(false), [bar])
  function motion(e: PointerEvent<HTMLButtonElement>) {
    const d = drag.current
    if (!d || d.pointer !== e.pointerId) return
    if (d.what === 'move') {
      const rect = d.row.getBoundingClientRect()
      // Once the bar leaves its row, never turn sideways drift into a date edit.
      if (d.vertical || e.clientY < rect.top || e.clientY >= rect.bottom) {
        d.vertical = true
        preview(null)
        show(null)
        const target = document
          .elementsFromPoint(e.clientX, e.clientY)
          .find(
            (el): el is HTMLElement =>
              el instanceof HTMLElement &&
              el.hasAttribute('data-chart-row') &&
              el !== d.row &&
              el.parentElement === d.row.parentElement &&
              !el.classList.contains('divider'),
          )
        if (d.target !== target) {
          d.target?.removeAttribute('data-swap-target')
          d.target = target
          target?.setAttribute('data-swap-target', '')
        }
        return
      }
    }
    const n = Math.round((e.clientX - d.x) / d.step)
    if (!n && !d.result) return
    // Keep the whole interval when moving a clipped bar. Don't let a drag
    // push an edge farther out of view or make its hit target disappear.
    const min = Math.min(0, bounds.first - bar.start)
    const max = Math.max(0, bounds.last - bar.end)
    const move = Math.min(max, Math.max(min, n))
    d.result =
      d.what === 'start'
        ? [Math.min(bar.end, bounds.last, Math.max(bounds.first, bar.start + n)), bar.end]
        : d.what === 'end'
          ? [bar.start, Math.max(bar.start, bounds.first, Math.min(bounds.last, bar.end + n))]
          : [bar.start + move, bar.end + move]
    preview(d.result)
    tooltip(e.currentTarget, e.clientX)
  }
  function finish(commit: boolean) {
    const d = drag.current
    if (!d) return
    drag.current = null
    d.controller.abort()
    d.target?.removeAttribute('data-swap-target')
    dragged.current = !commit || !!d.vertical || !!d.result
    if (!dragged.current) return
    preview(null)
    show(null)
    if (!commit) return
    if (d.vertical) {
      if (d.target) ops?.swap(Number(d.row.dataset.chartRow), Number(d.target.dataset.chartRow))
    } else if (d.result && (d.result[0] !== bar.start || d.result[1] !== bar.end)) {
      ops?.place(bar, ...d.result)
    }
  }
  const mark = visibleInterval({ start, end, progress: bar.progress }, bounds)
  if (!mark) return null
  const authored = fill(bar.fill)
  return (
    <button
      type="button"
      className={`mark ${span ? 'moving' : ''}`}
      // The default pressed-button filter would anchor the fixed tip to the dragged bar.
      style={{ left: pct(mark.left), width: pct(mark.width), filter: 'none' }}
      aria-label={`${name} · ${value}`}
      aria-disabled={!ops}
      onFocus={(e) => tooltip(e.currentTarget)}
      onBlur={() => show(null)}
      onKeyDown={(e) => {
        if (e.key === 'Escape') show(null)
      }}
      onPointerEnter={(e) => tooltip(e.currentTarget, e.clientX)}
      onPointerLeave={() => {
        if (!drag.current) show(null)
      }}
      onPointerDown={down}
      onPointerMove={motion}
      onPointerUp={(e) => {
        if (drag.current?.pointer !== e.pointerId) return
        motion(e)
        finish(true)
      }}
      onPointerCancel={(e) => {
        if (drag.current?.pointer === e.pointerId) finish(false)
      }}
      onLostPointerCapture={(e) => {
        if (drag.current?.pointer === e.pointerId) finish(false)
      }}
      onClick={(e) => {
        if (!dragged.current || e.detail === 0) ops?.editBar(bar)
        dragged.current = false
        show(null)
      }}
    >
      <span className="paint" style={{ backgroundColor: mark.progress === undefined ? authored : undefined }}>
        {mark.progress !== undefined && (
          <span className="progress" style={{ width: pct(mark.progress), backgroundColor: authored }} />
        )}
      </span>
      {ops && start >= bounds.first && <span data-handle="start" />}
      {ops && end <= bounds.last && <span data-handle="end" />}
      {tip && (
        <span className="chart-tip" role="tooltip" style={tip}>
          <strong>{value}</strong>
          <span>{name}</span>
        </span>
      )}
    </button>
  )
}

// Horizontal movement belongs to a figure; the document owns vertical scrolling.
// Read the rendered track, not the viewport, since the sticky label is not a slot.
function geometry(el: HTMLElement, units: number) {
  const { left, width } = el.querySelector('.chart-headers')!.getBoundingClientRect()
  const frozen = el.querySelector('.chart-head .chart-label')!.getBoundingClientRect().width
  const frame = el.getBoundingClientRect()
  return { left, width, step: width / units, available: frame.width - frozen, frame, scale: cssScale(el) }
}
function panKeys(e: KeyboardEvent<HTMLDivElement>, units: number) {
  if (e.ctrlKey || e.metaKey || e.altKey) return
  const el = e.currentTarget
  if (el.clientWidth >= el.scrollWidth) return
  if (e.key === 'Home') el.scrollLeft = 0
  else if (e.key === 'End') el.scrollLeft = el.scrollWidth
  else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
    const { step, scale } = geometry(el, units)
    el.scrollLeft += (e.key === 'ArrowLeft' ? -1 : 1) * (step / scale)
  } else return
  e.preventDefault()
}
const zoomSteps = [minZoom, 33, 50, 67, 80, 100, 125, 150, 175, 200, 250, 300, 350, maxZoom]
function PanControls({
  hasRows,
  axis,
  ops,
  scroll,
  id,
  onExtend,
  scrollToEnd = 0,
  bounds: { first, last },
  units,
  viewport,
  saveViewport,
  setPitch,
  showRange,
}: Figure &
  Pick<TimelineProps, 'onExtend' | 'scrollToEnd'> & {
    scroll: RefObject<HTMLDivElement | null>
    id: string
    viewport: Viewport
    saveViewport: (vp: Viewport) => void
    setPitch: (px: number) => void
    hasRows: boolean
    showRange: boolean
  }) {
  const { zoom } = viewport
  const lastRequest = useRef(scrollToEnd)
  const anchor = useRef<{ fraction: number; x: number } | null>(null)
  const edge = useRef<'start' | 'end' | null>(null)
  const [visible, setVisible] = useState({ start: first, end: last, previous: false, next: false })
  function changeZoom(value: number, pointer?: number) {
    const next = clampZoom(value)
    if (next === zoom) return
    const el = scroll.current!
    const { left, width, available, frame } = geometry(el, units)
    const from = Math.max(left, frame.right - available)
    const to = Math.min(left + width, frame.right)
    const x = pointer !== undefined && pointer >= from && pointer <= to ? pointer : (from + to) / 2
    if (width) anchor.current = { fraction: (x - left) / width, x }
    saveViewport({ ...viewport, zoom: next })
  }
  function trim(side: 'start' | 'end' | 'reset') {
    edge.current = side === 'end' ? 'end' : 'start'
    saveViewport(side === 'reset' ? { ...fullView, zoom } : { ...viewport, [side]: viewport[side] + 12 })
  }
  const wheel = useEffectEvent((e: WheelEvent) => {
    const el = scroll.current!
    const delta = e.deltaY * (e.deltaMode === 1 ? 24 : e.deltaMode === 2 ? el.clientWidth : 1)
    if (e.ctrlKey) {
      // Don't hand off to page zoom, even at the chart's zoom limits.
      e.preventDefault()
      if (!delta || e.buttons || el.matches(':active')) return
      const scale = Math.exp((-Math.sign(delta) * Math.min(160, Math.abs(delta))) / 450)
      const next = Math.round(zoom * scale)
      changeZoom(next === zoom ? zoom - Math.sign(delta) : next, e.clientX)
    } else if (e.shiftKey && !e.metaKey && !e.deltaX && delta && el.clientWidth < el.scrollWidth) {
      // Native trackpad deltaX still pans. Ordinary wheels scroll the document.
      e.preventDefault()
      el.scrollLeft += e.deltaMode === 0 ? delta / cssScale(el) : delta
    }
  })
  useLayoutEffect(() => {
    const el = scroll.current
    if (!el) return // The scroller is the next sibling; its ref attaches after the first mount.
    if (scrollToEnd > lastRequest.current || edge.current) {
      el.style.removeProperty('--alignment')
      el.scrollLeft = edge.current === 'start' ? 0 : el.scrollWidth
    } else if (anchor.current) {
      // Use the new rendered width, including fit-to-paper and reader sizing.
      const { left, width, frame, scale } = geometry(el, units)
      const drift = left + anchor.current.fraction * width - anchor.current.x
      const paper = el.querySelector('.timeline')!.getBoundingClientRect()
      const space = frame.width - paper.width
      if (space > 0.5) {
        // When zooming out past fit, use the free margin instead of scrollLeft.
        const margin = paper.left - frame.left - drift
        el.style.setProperty('--alignment', String(Math.max(0, Math.min(1, margin / space))))
      } else el.scrollLeft += drift / scale
    }
    edge.current = null
    anchor.current = null
    lastRequest.current = scrollToEnd
  }, [scroll, scrollToEnd, first, last, units, zoom])
  useEffect(() => {
    const el = scroll.current!
    const handle = (e: WheelEvent) => wheel(e)
    el.addEventListener('wheel', handle, { passive: false })
    const measure = () => {
      const { step, available, frame, scale } = geometry(el, units)
      if (!step) return
      setPitch(Math.max(1, Math.floor(step / scale)))
      // The scroller and paper can round their edges independently. Allow a
      // rendered pixel at the far end and use the exact width for the dates.
      const paper = el.querySelector('.timeline')!.getBoundingClientRect()
      const previous = el.scrollLeft > 0,
        next = paper.right > frame.right + 1
      const left = previous && !next ? paper.width - frame.width : Math.max(0, frame.left - paper.left)
      const start = previous ? Math.min(last, first + Math.floor((left + 0.5) / step)) : first
      const end = next
        ? Math.max(start, Math.min(last, first + Math.ceil((left + available - 0.5) / step) - 1))
        : last
      setVisible((old) =>
        old.start === start && old.end === end && old.previous === previous && old.next === next
          ? old
          : { start, end, previous, next },
      )
    }
    measure()
    const resize = new ResizeObserver(measure)
    resize.observe(el)
    resize.observe(el.querySelector('.chart-headers')!)
    el.addEventListener('scroll', measure)
    return () => {
      resize.disconnect()
      el.removeEventListener('scroll', measure)
      el.removeEventListener('wheel', handle)
    }
  }, [scroll, first, last, units, setPitch])
  function pan(direction: number) {
    const el = scroll.current!
    const { step, available, scale } = geometry(el, units)
    el.scrollLeft += direction * Math.max(1, Math.floor((available * 0.8) / step)) * (step / scale)
  }
  const overflow = visible.previous || visible.next
  const trimmed = !!(viewport.start || viewport.end)
  return (
    <div className="timeline-nav no-print">
      {axis?.unit === 'month' && (ops || trimmed) && (
        <div className="pan-controls year-controls">
          {onExtend && (
            <button type="button" className="extend-plan" onClick={onExtend}>
              <Plus /> Extend a year
            </button>
          )}
          {ops && (units > 12 || trimmed) && (
            <>
              <button
                type="button"
                disabled={units <= 12}
                onClick={() => trim('start')}
                title="Hide the first 12 months from view. No dates or activities are deleted."
              >
                Hide first year
              </button>
              <button
                type="button"
                disabled={units <= 12}
                onClick={() => trim('end')}
                title="Hide the last 12 months from view. No dates or activities are deleted."
              >
                Hide last year
              </button>
            </>
          )}
          {trimmed && (
            <button type="button" className="show-years" onClick={() => trim('reset')}>
              Show all years
            </button>
          )}
        </div>
      )}
      <div className="pan-controls">
        {(overflow || trimmed || showRange) && (
          <span className="pan-range" aria-live="polite">
            {range(axis, visible)}
          </span>
        )}
        {overflow && (
          <>
            <button
              type="button"
              className="pan-prev"
              aria-controls={id}
              aria-label="Previous dates"
              title="Previous dates · Shift + wheel or left arrow"
              disabled={!visible.previous}
              onClick={() => pan(-1)}
            >
              <ChevronLeft />
              <span>Previous</span>
            </button>
            <button
              type="button"
              className="pan-next"
              aria-controls={id}
              aria-label="Next dates"
              title="Next dates · Shift + wheel or right arrow"
              disabled={!visible.next}
              onClick={() => pan(1)}
            >
              <span>Next</span>
              <ChevronRight />
            </button>
          </>
        )}
        <div className="zoom-controls" role="group" aria-label="Timeline zoom">
          <button
            type="button"
            aria-label="Zoom out"
            title="Zoom out · Ctrl + scroll down"
            aria-controls={id}
            disabled={zoom <= minZoom}
            onClick={() => changeZoom(zoomSteps.findLast((z) => z < zoom) ?? minZoom)}
          >
            <Minus />
          </button>
          <button
            type="button"
            aria-label={`Reset zoom · ${zoom}%`}
            title="Reset zoom to 100%"
            aria-controls={id}
            onClick={() => changeZoom(100)}
          >
            {zoom}%
          </button>
          <button
            type="button"
            aria-label="Zoom in"
            title="Zoom in · Ctrl + scroll up"
            aria-controls={id}
            disabled={zoom >= maxZoom}
            onClick={() => changeZoom(zoomSteps.find((z) => z > zoom) ?? maxZoom)}
          >
            <Plus />
          </button>
        </div>
      </div>
      {ops && (
        <div className="timeline-hint" id={`${id}-hint`}>
          <span className="zoom-hint">
            <kbd>Ctrl</kbd> + scroll to zoom
          </span>
          {overflow && (
            <span>
              <kbd>Shift</kbd> + scroll to move left or right
            </span>
          )}
          {hasRows && (
            <>
              <span>
                <MousePointerClick /> Click to edit
              </span>
              <span>
                <GripVertical /> Drag to move or swap rows
              </span>
              <span>
                <MoveHorizontal /> Pull edges to resize
              </span>
            </>
          )}
        </div>
      )}
    </div>
  )
}

type Guide = Rule & { today?: boolean }
function useGuides(
  { chart, axis, ops, bounds: { first, last }, units }: Figure,
  scroll: RefObject<HTMLDivElement | null>,
  showMilestones: boolean,
) {
  const [preview, setPreview] = useState<{ rule: Rule; slot: number } | null>(null)
  const drag = useRef<{
    rule: Rule
    pointer: number
    target: HTMLButtonElement
    x: number
    y: number
    origin: number
    slot?: number
  } | null>(null)
  const skipClick = useRef(false)
  const editable = !!ops && showMilestones && chart.rules.length > 0
  function cancel() {
    const d = drag.current
    if (!d) return
    drag.current = null
    setPreview(null)
    if (d.target.hasPointerCapture(d.pointer)) d.target.releasePointerCapture(d.pointer)
  }
  useLayoutEffect(() => {
    if (!editable) return
    function escape(e: globalThis.KeyboardEvent) {
      if (e.key !== 'Escape' || !drag.current) return
      e.preventDefault()
      cancel()
    }
    window.addEventListener('keydown', escape, true)
    window.addEventListener('blur', cancel)
    return () => {
      window.removeEventListener('keydown', escape, true)
      window.removeEventListener('blur', cancel)
      cancel()
    }
  }, [editable, chart, first, last])
  function down(e: PointerEvent<HTMLButtonElement>, rule: Rule) {
    if (!editable || !e.isPrimary || e.button !== 0 || drag.current) return
    const { left, step } = geometry(scroll.current!, units)
    if (!step) return
    e.currentTarget.setPointerCapture(e.pointerId)
    skipClick.current = true
    drag.current = {
      rule,
      pointer: e.pointerId,
      target: e.currentTarget,
      x: e.clientX,
      y: e.clientY,
      origin: (e.clientX - left) / step,
    }
  }
  function motion(e: PointerEvent<HTMLButtonElement>) {
    const d = drag.current
    if (!d || e.pointerId !== d.pointer) return
    // A label can be shifted inward, or stacked under a coincident rule.
    // Preserve the grab offset in slots, even if the paper pans or zooms.
    const { left, step } = geometry(scroll.current!, units)
    if (
      !step ||
      (d.slot === undefined && Math.hypot(e.clientX - d.x, e.clientY - d.y) < Math.min(4, step / 2))
    )
      return
    const delta = Math.round((e.clientX - left) / step - d.origin)
    const slot = Math.max(first, Math.min(last, d.rule.slot + delta))
    if (slot === d.slot) return
    d.slot = slot
    setPreview({ rule: d.rule, slot })
  }
  function finish(e: PointerEvent<HTMLButtonElement>) {
    const d = drag.current
    if (!d || e.pointerId !== d.pointer) return
    motion(e)
    drag.current = null
    setPreview(null)
    skipClick.current = d.slot !== undefined
    if (d.slot !== undefined && d.slot !== d.rule.slot) ops?.placeRule(d.rule, d.slot)
  }
  function interrupted(e: PointerEvent<HTMLButtonElement>) {
    if (drag.current?.pointer === e.pointerId) cancel()
  }
  function actions(rule: Guide) {
    if (!ops) return { disabled: true }
    if (rule.today) return { onClick: ops.today }
    return {
      onPointerDown: (e: PointerEvent<HTMLButtonElement>) => down(e, rule),
      onPointerMove: motion,
      onPointerUp: finish,
      onPointerCancel: interrupted,
      onLostPointerCapture: interrupted,
      onClick: (e: MouseEvent) => {
        // A cancelled or no-op drag can still emit a click. Keyboard clicks
        // have no pointer sequence and must remain available after either.
        if (!drag.current && (!skipClick.current || e.detail === 0)) ops.editRule(rule)
      },
    }
  }
  const guides: Guide[] = showMilestones ? chart.rules.slice() : []
  if (chart.today !== undefined) {
    const label = axis?.unit === 'month' ? '' : (chart.todayLabel ?? 'TODAY')
    guides.unshift({
      today: true,
      slot: chart.today,
      label,
      rawLabel: label,
      color: chart.todayColor ?? 'blue',
      thickness: chart.todayThickness,
      style: chart.todayStyle,
    })
  }
  return guides
    .filter((g) => g.slot >= first && g.slot <= last)
    .map((rule) => {
      // Only the projection moves. The TeX editor keys sites by the original Rule.
      const slot = preview?.rule === rule ? preview.slot : rule.slot
      const at = guideBoundary({ slot, today: rule.today }, first)
      const label = rule.today && rule.label === 'TODAY' ? 'Today line' : rule.label || 'Milestone'
      const title = `${label} · ${slotLabel(axis, slot)}`
      const button = { title, 'aria-label': title, 'data-slot': slot, ...actions(rule) }
      return { rule, at, slot, button }
    })
}
type GuideProps = { guides: ReturnType<typeof useGuides>; units: number; pitch: number }
function GuideLines({ guides, units, pitch }: GuideProps) {
  const count = new Map<number, number>(),
    seen = new Map<number, number>()
  for (const { at } of guides) count.set(at, (count.get(at) ?? 0) + 1)
  return (
    <div className="guides">
      {guides.map(({ rule, at, slot, button }, i) => {
        const { color, style, thickness, today } = rule
        // Fan out coincident rules without shifting the first one (Today
        // when present) as milestones are shown and hidden.
        const index = seen.get(at) ?? 0
        seen.set(at, index + 1)
        const total = count.get(at)!
        const rank = (index % 2 ? 1 : -1) * Math.ceil(index / 2)
        const gap = Math.min(3, 10 / total, pitch / (total + 1))
        const offset = rank * gap
        // Split the wider pointer target at the midpoints between strokes.
        // Reserve Today's share too, so it can't move a nearby milestone.
        const radius = Math.min(12, pitch / 2)
        const start = rank === -Math.floor((total - 1) / 2) ? -radius : offset - gap / 2
        const end = rank === Math.floor(total / 2) ? radius : offset + gap / 2
        const weight =
          thickness === 'ultra thick' ? 3 : thickness?.endsWith('thick') || (today && !thickness) ? 2 : 1
        return (
          <Fragment key={i}>
            {!today && !button.disabled && (
              <button
                type="button"
                className="milestone-hit"
                {...button}
                aria-label={`Edit milestone line · ${button.title}`}
                tabIndex={rule.label ? -1 : 0}
                style={{ left: pct(at / units), marginLeft: start, width: end - start }}
              />
            )}
            <span
              aria-hidden="true"
              data-slot={slot}
              className={today ? 'today-line' : 'milestone-line'}
              data-first={at === 0 || undefined}
              style={{
                left: pct(at / units),
                marginLeft: at === 0 ? 0 : offset - weight / 2,
                borderLeftColor: ink(color),
                borderLeftWidth: weight,
                borderLeftStyle:
                  style === 'dotted' || style === 'dashed' || style === 'solid'
                    ? style
                    : today
                      ? 'solid'
                      : 'dashed',
                opacity: thickness === 'ultra thin' ? 0.75 : 1,
              }}
            />
          </Fragment>
        )
      })}
    </div>
  )
}
function GuideLabels({ guides, units, pitch }: GuideProps) {
  const labels = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (!labels.current) return
    const buttons = [...labels.current.querySelectorAll('button')]
    function place() {
      // Measure after formatting and edge clamping. Sort only the measurements:
      // moving a button in the DOM would break focus and pointer capture mid-drag.
      const intervals = buttons.map((button) => {
        const { left, right } = button.getBoundingClientRect()
        return { left, right, wrapper: button.parentElement! }
      })
      const ends: number[] = []
      for (const { left, right, wrapper } of intervals.sort((a, b) => a.left - b.left)) {
        let row = ends.findIndex((end) => end <= left)
        if (row < 0) row = ends.length
        ends[row] = right
        wrapper.style.gridRowStart = String(row + 1)
      }
    }
    place()
    const resize = new ResizeObserver(place)
    for (const button of buttons) {
      resize.observe(button) // Font changes can resize the text without moving the anchor.
      resize.observe(button.parentElement!) // Resizing the axis can do the reverse.
    }
    // Print can change both widths without a resize callback before the page is captured.
    const print = window.matchMedia('print')
    print.addEventListener('change', place)
    return () => {
      resize.disconnect()
      print.removeEventListener('change', place)
    }
  }, [guides, units, pitch])
  if (!guides.some((g) => g.rule.label)) return null
  return (
    <div className="chart-row guide-row">
      <div className="chart-label" />
      <div className="guide-labels chart-key" ref={labels}>
        {guides.map(({ rule, at, button }, i) => {
          if (!rule.label) return null
          // Columns constrain wrapping and position, not which row the caption occupies.
          const radius = Math.ceil(Math.min(130, (rule.label.length + 1) * 6) / pitch)
          // At the start or end, shift the label's space inwards instead of
          // losing half of it (notably TODAY in January on a compact chart).
          const start = Math.max(0, Math.min(at - radius, units - 2 * radius))
          const end = Math.min(units, start + 2 * radius)
          const style = {
            gridColumn: `${start + 1} / ${end + 1}`,
            '--anchor': `${(100 * (at - start)) / (end - start)}cqi`,
            '--bleed': end === units ? 'var(--end-pad)' : '0px',
            color: ink(rule.color, true),
          } as CSSProperties
          return (
            <div className={`guide-label ${rule.today ? 'today-label' : ''}`} key={i} style={style}>
              <button type="button" {...button}>
                {formatted(rule)}
              </button>
            </div>
          )
        })}
      </div>
    </div>
  )
}

function groupStyle(group: PlanGroup) {
  const { accent, tint } = groupPaint(group.color)
  return { '--group-accent': accent, '--group-tint': tint } as CSSProperties
}

function ActivityGroup({
  group,
  first,
  last,
  ops,
  children,
}: {
  group: PlanGroup
  first: boolean
  last: boolean
  ops?: Operations
  children: ReactNode
}) {
  const id = useId()
  // Reader and snapshot disclosures are local, never edits to the saved group.
  const [local, fold] = useState<boolean>()
  const folded = (ops?.toggleGroup ? undefined : local) ?? group.folded ?? false
  const label = `${folded ? 'Expand' : 'Collapse'} group ${group.name}`
  const text = useRef<HTMLSpanElement>(null)
  const { tip, show, tooltip } = useChartTip()
  function revealName() {
    if (text.current && text.current.scrollWidth > text.current.clientWidth) tooltip(text.current)
  }
  return (
    <>
      <div className="chart-row group-row" style={groupStyle(group)}>
        <div className="chart-label">
          <button
            type="button"
            className="group-toggle"
            aria-expanded={!folded}
            aria-controls={id}
            onFocus={revealName}
            onBlur={() => show(null)}
            onPointerEnter={revealName}
            onPointerLeave={() => show(null)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') show(null)
            }}
            aria-label={label}
            onClick={() => (ops?.toggleGroup ? ops.toggleGroup(group.id) : fold(!folded))}
          >
            {folded ? <ChevronRight /> : <ChevronDown />}
            <span ref={text}>{group.name}</span>
          </button>
          {tip && (
            <div role="tooltip" className="chart-tip" style={tip}>
              {group.name}
            </div>
          )}
          {ops && (
            <div className="group-actions no-print">
              {ops.addInGroup && (
                <IconButton
                  className="group-add"
                  name={`Add activity to ${group.name}`}
                  onClick={() => ops.addInGroup?.(group.id)}
                >
                  <Plus />
                </IconButton>
              )}
              {ops.editGroup && (
                <IconButton name={`Edit group ${group.name}`} onClick={() => ops.editGroup?.(group.id)}>
                  <Pencil />
                </IconButton>
              )}
              {ops.moveGroup && (
                <>
                  <IconButton
                    name={`Move group ${group.name} up`}
                    disabled={first}
                    onClick={() => ops.moveGroup?.(group.id, -1)}
                  >
                    <ChevronUp />
                  </IconButton>
                  <IconButton
                    name={`Move group ${group.name} down`}
                    disabled={last}
                    onClick={() => ops.moveGroup?.(group.id, 1)}
                  >
                    <ChevronDown />
                  </IconButton>
                </>
              )}
            </div>
          )}
        </div>
      </div>
      <div id={id} className={folded ? 'group-items folded' : 'group-items'}>
        {children}
      </div>
    </>
  )
}

function DividerLine({ bar, ops }: { bar: Bar; ops?: Operations }) {
  // A divider spans the entire chart, including when the viewport is trimmed.
  // Improve the old app's faint default on screen without rewriting imported or saved TeX.
  const color =
    bar.fill === defaultSeparatorColor || bar.fill === 'gray!20'
      ? undefined
      : (ink(bar.fill) ?? fill(bar.fill))
  const line = <span className="band" style={{ backgroundColor: color }} />
  if (!ops) return line
  return (
    <button
      type="button"
      className="divider-edit"
      aria-label="Edit divider"
      title="Edit divider"
      onClick={() => ops.editDivider(bar)}
    >
      {line}
    </button>
  )
}

function ActivityRow({
  view,
  index,
  bars: row,
  name,
  first,
  last,
}: {
  view: Figure
  index: number
  bars: Bar[]
  name: string
  first: boolean
  last: boolean
}) {
  const { ops } = view
  if (!row.length)
    return (
      <div className="chart-row spacer">
        <div className="chart-label" />
        <div className="track" />
      </div>
    )
  const divider = row.length === 1 && row[0].separator
  const title = rowTitle(row, name)
  const lanes = lanesFor(row)
  return (
    <div className={`chart-row ${divider ? 'divider' : ''}`} data-chart-row={index}>
      <div className="chart-label" title={name}>
        {ops && !divider ? (
          <button type="button" className="row-title" aria-label={name} onClick={() => ops.editBar(row[0])}>
            {title}
          </button>
        ) : (
          <span>{title}</span>
        )}
        {ops && (
          <div className="row-actions">
            <IconButton
              name={`Move row ${index + 1} up`}
              disabled={first}
              onClick={() => ops.move(index, -1)}
            >
              <ChevronUp />
            </IconButton>
            <IconButton
              name={`Move row ${index + 1} down`}
              disabled={last}
              onClick={() => ops.move(index, 1)}
            >
              <ChevronDown />
            </IconButton>
            {!divider && (
              <IconButton name={`Add interval to ${name}`} onClick={() => ops.append(row.at(-1)!)}>
                <ListPlus />
              </IconButton>
            )}
            <IconButton
              name={divider ? 'Delete divider' : `Delete first interval of ${name}`}
              onClick={() => ops.remove(row[0])}
            >
              <Trash2 />
            </IconButton>
          </div>
        )}
      </div>
      <div className="row-tracks">
        {lanes.map((lane, n) => (
          <div className="track" key={n}>
            {lane.map((b, j) =>
              b.separator ? (
                <DividerLine key={j} bar={b} ops={ops} />
              ) : (
                <Mark {...view} key={j} label={name} bar={b} />
              ),
            )}
          </div>
        ))}
      </div>
    </div>
  )
}

// The print layout fits the whole axis and opens every disclosure. Reproject
// cropped figures synchronously for the browser's print snapshot, not for save.
function usePrintView(viewport: Viewport | undefined, scroll: RefObject<HTMLDivElement | null>) {
  const [printing, setPrinting] = useState(false)
  const trimmed = !!(viewport?.start || viewport?.end)
  useEffect(() => {
    if (!trimmed) return
    const media = window.matchMedia('print')
    let left: number | undefined
    function before() {
      left ??= scroll.current?.scrollLeft
      flushSync(() => setPrinting(true))
    }
    function after() {
      flushSync(() => setPrinting(false))
      if (scroll.current && left !== undefined) scroll.current.scrollLeft = left
      left = undefined
    }
    const sync = () => (media.matches ? before() : after())
    window.addEventListener('beforeprint', before)
    window.addEventListener('afterprint', after)
    media.addEventListener('change', sync)
    return () => {
      window.removeEventListener('beforeprint', before)
      window.removeEventListener('afterprint', after)
      media.removeEventListener('change', sync)
    }
  }, [trimmed, scroll])
  return printing ? fullView : viewport
}

// A partial year may be a single month. Below the width of even a
// vertical label, show its exact dates in the range above the figure.
const minYearWidth = 11
function headingClass(level: number, { span, label }: Chart['headers'][number][number], pitch: number) {
  const width = span * pitch
  if (level === 0 && /^\d{4}$/.test(label)) {
    if (width < minYearWidth) return 'short-year year-edge'
    if (span === 1) return 'short-year'
    if (width < 24) return 'partial-year'
    if (width < 36) return 'small-year'
  }
  if (level === 1 && width < 22 && /^Q[1-4]$/.test(label)) return 'single-quarter'
}

export function Timeline({
  chart,
  axis,
  ops,
  groups,
  onExtend,
  scrollToEnd,
  showMilestones = true,
  viewport: saved,
  saveViewport,
}: TimelineProps) {
  const scroll = useRef<HTMLDivElement>(null)
  const id = useId()
  const [pitch, setPitch] = useState(24)
  const [local, setLocal] = useState<Viewport>()
  const selected = usePrintView(saveViewport ? saved : (local ?? saved), scroll)
  const { viewport, bounds, units } = chartView(chart, axis, selected)
  const { first, last } = bounds
  const view = { chart, axis, ops, bounds, units }
  const guides = useGuides(view, scroll, showMilestones)
  const sections = timelineSections(chart, bounds, groups)
  const grouped = sections.some((section) => section.group)
  const hasRows = sections.some((section) => section.rows.length)
  const names: string[] = []
  let groupLength = 0,
    longest = 0
  for (const { group, rows } of sections) {
    if (group) groupLength = Math.max(groupLength, group.name.length)
    for (const { index, bars } of rows) {
      // A visible continuation may rely on a label in the hidden part of its row.
      names[index] = rowName(bars.some((bar) => bar.label) ? bars : chart.rows[index])
      longest = Math.max(longest, names[index].length)
    }
  }
  // Reserve room for the disclosure and the four editor buttons before clipping the title.
  const labelWidth = `${longest * 0.54 + 2.25}em`
  const groupWidth = `${groupLength * 0.59 + 2.5}em + ${ops ? 112 : 0}px`
  const headers = useMemo(() => visibleHeaders(chart, { first, last }, axis), [chart, first, last, axis])
  const month = axis?.unit === 'month'
  const day = axis?.unit === 'day'
  const headerRows = useMemo(
    () =>
      headers.map((row, i) => {
        // Thin weekdays only. Keep quarters, day numbers and custom titles.
        const printOnly =
          day && i === 2 && pitch < 22 && row.every((c) => /^(Sun|Mon|Tue|Wed|Thu|Fri|Sat)$/.test(c.label))
        return (
          <div className={printOnly ? 'slots print-detail' : 'slots'} key={i}>
            {row.map((cell, j) => (
              <span
                key={j}
                style={{ gridColumn: `span ${cell.span}` }}
                title={cell.label}
                className={headingClass(i, cell, pitch)}
              >
                {cell.label}
              </span>
            ))}
          </div>
        )
      }),
    [headers, day, pitch],
  )
  const style = {
    '--columns': units,
    '--preferred-label': grouped ? `max(${labelWidth}, ${groupWidth})` : labelWidth,
    // Measure month axes against the actual space after labels and end padding.
    // Days and custom headings keep their existing minimum slot width.
    '--pitch': month ? '0px' : '29px',
    '--zoom': axisScale(axis, units, viewport.zoom),
    // Keep the scale fixed even when a label at the end is toggled off.
    '--end-pad': chart.rules.some((g) => g.slot === last && g.label) ? '2.4em' : '1.25em',
  } as CSSProperties
  return (
    <div
      className="viz-root"
      data-unit={axis?.unit}
      data-compact={pitch < 20 || undefined}
      data-grouped={grouped || undefined}
      style={style}
    >
      <PanControls
        {...{ ...view, id, scroll, onExtend, scrollToEnd, viewport, setPitch, hasRows }}
        showRange={month && headers[0].some((cell) => cell.span * pitch < minYearWidth)}
        saveViewport={saveViewport ?? setLocal}
      />
      <div
        ref={scroll}
        id={id}
        className="timeline-scroll"
        tabIndex={0}
        role="region"
        aria-label="Timeline"
        aria-describedby={ops ? `${id}-hint` : undefined}
        aria-keyshortcuts="ArrowLeft ArrowRight Home End"
        onKeyDown={(e) => panKeys(e, units)}
      >
        <div className="timeline">
          <div className="chart-row chart-head">
            <div className="chart-label">{(ops || grouped) && 'Activity'}</div>
            <div className="chart-headers">{headerRows}</div>
          </div>
          <div className="chart-rows">
            {sections.map(({ group, rows, first, last }) => {
              const items = rows.map((row) => (
                <ActivityRow key={row.index} view={view} name={names[row.index]} {...row} />
              ))
              return group ? (
                <ActivityGroup key={`g${group.id}`} group={group} ops={ops} first={first} last={last}>
                  {items}
                </ActivityGroup>
              ) : (
                <Fragment key="ungrouped">{items}</Fragment>
              )
            })}
            {!hasRows && !grouped && (
              <div className="chart-row no-row">
                <div className="chart-label">
                  {chart.rows.length ? 'No activities in view' : 'No activities yet'}
                </div>
                <div className="track" />
              </div>
            )}
            <GuideLines guides={guides} units={units} pitch={pitch} />
          </div>
          <GuideLabels guides={guides} units={units} pitch={pitch} />
        </div>
      </div>
    </div>
  )
}
export function ChartTable({ chart, axis, ops, groups }: ViewData) {
  return (
    <div className="table-scroll" role="region" aria-label="Plan data" tabIndex={0}>
      <table className="chart-table" aria-label="Activities, milestones and Today line">
        <thead>
          <tr>
            <th scope="col">Row</th>
            <th scope="col">Activity or line</th>
            <th scope="col">Start</th>
            <th scope="col">End</th>
            <th scope="col">Progress</th>
            {ops && (
              <th scope="col" className="no-print">
                Edit
              </th>
            )}
          </tr>
        </thead>
        {rowSections(chart.rows.length, groups).map(({ group, rows }) => (
          <tbody key={group ? `g${group.id}` : 'ungrouped'}>
            {group && (
              <tr>
                <th scope="rowgroup" colSpan={ops ? 6 : 5} style={groupStyle(group)}>
                  {group.name}
                </th>
              </tr>
            )}
            {rows.map((i) =>
              chart.rows[i].map((b, j, row) => (
                <tr key={`${i}.${j}`}>
                  <td>{i + 1}</td>
                  <td>{b.separator ? 'Divider' : b.label || rowName(row)}</td>
                  <td>{b.separator ? '—' : slotLabel(axis, b.start)}</td>
                  <td>{b.separator ? '—' : slotLabel(axis, b.end)}</td>
                  <td>{b.progress === undefined ? '—' : `${b.progress}%`}</td>
                  {ops && (
                    <td>
                      {b.separator ? (
                        <>
                          <IconButton name="Edit divider" onClick={() => ops.editDivider(b)}>
                            <Pencil />
                          </IconButton>
                          <IconButton name="Delete divider" onClick={() => ops.remove(b)}>
                            <Trash2 />
                          </IconButton>
                        </>
                      ) : (
                        <IconButton
                          name={`Edit row ${i + 1} interval ${j + 1}`}
                          onClick={() => ops.editBar(b)}
                        >
                          <Pencil />
                        </IconButton>
                      )}
                    </td>
                  )}
                </tr>
              )),
            )}
          </tbody>
        ))}
        <tbody>
          {chart.rules.map((r, i) => (
            <tr key={`r${i}`}>
              <td>Flag</td>
              <td>{r.label || 'Milestone'}</td>
              <td colSpan={3}>{slotLabel(axis, r.slot)}</td>
              {ops && (
                <td>
                  <IconButton name="Edit milestone" onClick={() => ops.editRule(r)}>
                    <Pencil />
                  </IconButton>
                </td>
              )}
            </tr>
          ))}
          {chart.today !== undefined && (
            <tr>
              <td>Line</td>
              <td>
                Today line{chart.todayLabel && chart.todayLabel !== 'TODAY' ? ` · ${chart.todayLabel}` : ''}
              </td>
              <td colSpan={3}>{slotLabel(axis, chart.today)}</td>
              {ops && (
                <td>
                  <IconButton name="Edit Today line" onClick={ops.today}>
                    <Pencil />
                  </IconButton>
                </td>
              )}
            </tr>
          )}
        </tbody>
      </table>
    </div>
  )
}
