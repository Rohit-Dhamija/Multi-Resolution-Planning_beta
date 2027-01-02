import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArchiveRestore,
  ArrowUp,
  Camera,
  ChartGantt,
  Code2,
  Download,
  FileUp,
  Flag,
  Eye,
  EyeOff,
  Minus,
  History,
  ListPlus,
  Pencil,
  BookOpen,
  Maximize,
  Minimize,
  Moon,
  Sun,
  Plus,
  Printer,
  Settings2,
  TableProperties,
  X,
} from 'lucide-react'
import { iso, monthLabel, shortDate } from './calendar.ts'
import { axisFor, extendMonths, extensionHint, prompts, slotLabel, titles, type Layer } from './horizons.ts'
import {
  duplicateBar,
  labelContinuation,
  parseTex,
  removeBar,
  swapRows,
  todaySetting,
  updateBar,
  updateRule,
  type Bar,
  type Chart,
} from './tex.ts'
import { makePlan, sanitizedFilename, workingSource, type Plan, type Snapshot } from './workspace.ts'
import {
  groupActivity,
  type GroupChoice,
  putGroup,
  reconcileRows,
  removeRowIndex,
  reorderGroup,
  reorderRow,
  rowGroup,
} from './groups.ts'
import { GroupEditor, MonthPicker, OtherSheets } from './Organizer.tsx'
import { message } from './portable.ts'
import { Latex } from './Latex.tsx'
import { ChartTable, Timeline, type Operations } from './Timeline.tsx'
import { planExamples } from './planExamples.ts'
import { chartView, revealInterval, revealLastYear } from './viewport.ts'
import { useUndoShortcut } from './useUndoShortcut.ts'
import {
  DividerEditor,
  IntervalEditor,
  NewPlan,
  PlanSettings,
  SaveSnapshot,
  type Change,
} from './PlanDialogs.tsx'
import { Confirm, ErrorLine, HistoryButtons, IconButton, Modal, usePlanner } from './ui.tsx'

// Only these committed fields participate in chart history. App.edit clones
// before writing, so the previous render's values stay intact.
function chartState({ source, groups, viewport, followToday }: Plan) {
  return { source, groups, viewport, followToday }
}
type ChartState = ReturnType<typeof chartState>

const createLabel = { vision: 'New vision', projects: 'New project', monthly: 'New task' }
const views = {
  timeline: { label: 'Timeline', icon: ChartGantt },
  table: { label: 'Table', icon: TableProperties },
  source: { label: 'LaTeX', icon: Code2 },
}
type View = keyof typeof views
type Popup =
  | { group: string }
  | { kind: 'divider'; bar?: Bar }
  | { kind: 'bar'; inGroup: string; bar?: undefined; after?: undefined }
  | 'settings'
  | 'snapshot'
  | 'discard'
  | 'importError'
  | { file: string; name: string }
  | { remove: Bar }
  | Change
function read(source: string) {
  try {
    return { chart: parseTex(source) }
  } catch (err) {
    return { error: message(err) }
  }
}
// Keep the entire editor, its dialogs and the history in the fullscreen subtree.
function usePlanScreen(saveFailed: boolean) {
  const root = useRef<HTMLDivElement>(null)
  const [expanded, setExpanded] = useState(false)
  function leave() {
    setExpanded(false)
    if (root.current && document.fullscreenElement === root.current)
      void document.exitFullscreen().catch(() => setExpanded(document.fullscreenElement === root.current))
  }
  useEffect(() => {
    if (!expanded) return
    // Recovery actions live outside the reader. Never hide a failed save.
    if (saveFailed) return leave()
    function sync() {
      if (document.fullscreenElement !== root.current) setExpanded(false)
    }
    function escape(e: KeyboardEvent) {
      if (e.key === 'Escape' && !e.defaultPrevented && !document.querySelector('dialog[open]')) leave()
    }
    document.addEventListener('fullscreenchange', sync)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('fullscreenchange', sync)
      document.removeEventListener('keydown', escape)
    }
  }, [expanded, saveFailed])
  async function toggle() {
    if (expanded) return leave()
    setExpanded(true)
    try {
      await root.current?.requestFullscreen?.()
    } catch {
      // A denied or unsupported request still leaves the maximized CSS view.
    }
  }
  return { root, expanded, toggle }
}

function jumpTo(section: HTMLElement | null) {
  section?.focus({ preventScroll: true })
  section?.scrollIntoView({ block: 'start' })
}

function ChartNotes({ chart, date, range }: { chart: Chart; date?: string; range?: string }) {
  const caption = chart.caption.replace(/^(\w{3} \d{4}) -- (\w{3} \d{4})$/, '$1 – $2')
  return (
    <>
      {(date || caption) && (
        <p className="chart-caption">
          {date ? (
            <time dateTime={date}>{shortDate(date)}</time>
          ) : range ? (
            <>
              <span className="no-print">{range}</span>
              <span className="full-caption">{caption}</span>
            </>
          ) : (
            caption
          )}
        </p>
      )}
      {chart.warnings.length > 0 && (
        <details className="parse-notes">
          <summary>Some LaTeX is preserved but not shown in the preview</summary>
          {chart.warnings.map((w, i) => (
            <p key={i}>{w}</p>
          ))}
        </details>
      )}
    </>
  )
}
function SnapshotCard({ snap }: { snap: Snapshot }) {
  const { edit, download, navigate, notify } = usePlanner()
  const chart = useMemo(() => parseTex(snap.source), [snap.source])
  const [table, setTable] = useState(false)
  const preview = useMemo(() => {
    const axis = axisFor(snap.layer, chart, snap.calendarMonth)
    const groups = snap.groups?.map((g) => ({ ...g, folded: false }))
    return table ? <ChartTable {...{ chart, axis, groups }} /> : <Timeline {...{ chart, axis, groups }} />
  }, [chart, table, snap.layer, snap.groups])
  function copy() {
    const plan = makePlan(snap.layer, `${snap.name} · ${shortDate(snap.date)}`, snap.source)
    if (snap.groups) plan.groups = structuredClone(snap.groups)
    if (snap.calendarMonth) plan.calendarMonth = snap.calendarMonth
    edit((w) => w.plans.unshift(plan))
    navigate(plan.layer, plan.id)
    notify('Opened an editable copy. Your other plans are unchanged.')
  }
  return (
    <article className="card snapshot">
      <div className="spread">
        <h3>{snap.name}</h3>
        <div className="actions no-print">
          <button
            aria-label={table ? 'Snapshot timeline' : 'Snapshot table'}
            onClick={() => setTable(!table)}
          >
            {table ? <ChartGantt /> : <TableProperties />}
            {table ? 'Timeline' : 'Table'}
          </button>
          <button
            aria-label="Download snapshot LaTeX"
            onClick={() => download(`${sanitizedFilename(snap.name)}-${snap.date}.tex`, snap.source)}
          >
            <Download />
            LaTeX
          </button>
          <button onClick={copy}>
            <ArchiveRestore />
            Open as copy
          </button>
        </div>
      </div>
      {snap.note && <p className="preserve">{snap.note}</p>}
      {preview}
      <ChartNotes chart={chart} date={snap.date} />
    </article>
  )
}
function Versions({ plan, back, print }: { plan: Plan; back: () => void; print: () => void }) {
  const { data } = usePlanner()
  const [own, setOwn] = useState(false)
  const all = data.snapshots.filter((s) => s.layer === plan.layer)
  if (!all.length)
    return (
      <p className="hint no-print">
        Save a snapshot to see earlier plans here. Each snapshot keeps its own Today line.
      </p>
    )
  const snaps = all
    .filter((s) => !own || s.planId === plan.id)
    .sort((a, b) => b.date.localeCompare(a.date) || b.stamp.localeCompare(a.stamp))
  return (
    <>
      <div className="spread no-print">
        <h2>Planning history</h2>
        <div className="actions">
          {all.some((s) => s.planId !== plan.id) && (
            <div className="segment">
              <button aria-pressed={!own} onClick={() => setOwn(false)}>
                All plans
              </button>
              <button aria-pressed={own} onClick={() => setOwn(true)}>
                Current plan
              </button>
            </div>
          )}
          <button onClick={print} disabled={!snaps.length}>
            <Printer />
            Print history
          </button>
          <button onClick={back}>
            <ArrowUp />
            Back to plan
          </button>
        </div>
      </div>
      {!snaps.length && <p className="hint">No snapshots yet for this plan.</p>}
      {snaps.map((s) => (
        <SnapshotCard key={s.id} snap={s} />
      ))}
    </>
  )
}

type Examples = { month: string; dismiss: () => void }
function ExampleGroups({ layer, month, table, dismiss }: Examples & { layer: Layer; table: boolean }) {
  const figure = useMemo(() => planExamples(layer, month), [layer, month])
  return (
    <section className="card plan-examples no-print" aria-label="Example groups">
      <div className="spread">
        <div className="actions">
          <h2>Example groups</h2>
          <small>{figure.chart.caption.replace(' -- ', ' – ')} · Preview only, not saved</small>
        </div>
        <button
          type="button"
          onClick={dismiss}
          title="Hide both examples on all three charts. Show them again in Help."
        >
          <X /> Hide Example Goals
        </button>
      </div>
      {table ? <ChartTable {...figure} /> : <Timeline {...figure} />}
    </section>
  )
}

export function Plans({
  layer,
  plan,
  saveFailed,
  examples,
}: {
  layer: Layer
  plan: Plan
  saveFailed: boolean
  examples?: Examples
}) {
  const { data, edit, download, clock, guide } = usePlanner()
  const darkPaper = data.chartTheme === 'dark'
  const chartSwitch = (
    <IconButton
      name={darkPaper ? 'Switch to light charts' : 'Switch to dark charts'}
      className="chart-display no-print"
      onClick={() =>
        edit((w) => {
          w.chartTheme = darkPaper ? 'light' : 'dark'
        })
      }
    >
      {darkPaper ? <Sun /> : <Moon />}
    </IconButton>
  )
  const [mode, setMode] = useState<View>(plan.draft !== undefined ? 'source' : 'timeline')
  const { root, expanded, toggle } = usePlanScreen(saveFailed)
  const [tools, showTools] = useState(false)
  const reading = expanded && mode === 'timeline' && !tools
  function toggleScreen() {
    showTools(false)
    void toggle()
  }
  const heading = useRef<HTMLDivElement>(null)
  const history = useRef<HTMLElement>(null)
  const [scrollToEnd, scrollAfterExtend] = useState(0)
  const [editorKey, bumpKey] = useState(0)
  const [popup, dialog] = useState<Popup | null>(null)
  const [warning, warn] = useState('')
  const [fileError, fileMessage] = useState('')
  const [{ undo, redo }, setEdits] = useState<{ undo: ChartState[]; redo: ChartState[] }>({
    undo: [],
    redo: [],
  })
  const [showMilestones, setShowMilestones] = useState(true)
  const editable = !saveFailed && !reading && !popup && mode !== 'source'
  const undoEdit = editable && undo.length ? () => run(() => stepHistory('undo')) : undefined
  const redoEdit = editable && redo.length ? () => run(() => stepHistory('redo')) : undefined
  useUndoShortcut(undoEdit, redoEdit)
  const picker = useRef<HTMLInputElement>(null)
  const today = iso(clock)
  const applied = useMemo(
    () => workingSource(plan, today),
    [plan.source, plan.followToday, plan.calendarMonth, layer, today],
  )
  // Compare a draft with the source that opened in CodeMirror. A midnight
  // rollover during an unrelated edit must not turn off automatic tracking.
  const editorBase = useRef(applied)
  const source = plan.draft ?? applied
  const preview = useMemo(() => read(mode === 'source' ? source : applied), [mode, source, applied])
  const chart = preview.chart
  const axis = useMemo(
    () => (chart ? axisFor(layer, chart, plan.calendarMonth) : null),
    [layer, chart, plan.calendarMonth],
  )
  const close = () => dialog(null)
  function print(historyOnly: boolean) {
    const container = root.current!
    container.classList.toggle('print-history', historyOnly)
    if (historyOnly)
      window.addEventListener('afterprint', () => container.classList.remove('print-history'), { once: true })
    window.print()
  }
  function mutate(fn: (p: Plan) => void) {
    edit((w) => fn(w.plans.find((p) => p.id === plan.id)!))
  }
  function changePlan(fn: (p: Plan) => void) {
    mutate(fn)
    setEdits((edits) => ({ undo: [chartState(plan), ...edits.undo.slice(0, 19)], redo: [] }))
    warn('')
  }
  function stepHistory(direction: 'undo' | 'redo') {
    const back = direction === 'undo'
    const [target, ...rest] = back ? undo : redo
    const opposite = [chartState(plan), ...(back ? redo : undo)]
    mutate((p) => Object.assign(p, target))
    setEdits(back ? { undo: rest, redo: opposite } : { undo: opposite, redo: rest })
  }
  function commit(next: string, followToday?: boolean, group?: GroupChoice) {
    const updated = parseTex(next)
    const previous = mode === 'source' ? parseTex(editorBase.current) : chart!
    const extended = updated.last > previous.last
    let revealedEnd = false
    changePlan((p) => {
      if (p.viewport && extended && mode !== 'source') p.viewport.end = 0
      else if (previous.first !== updated.first || previous.last !== updated.last) delete p.viewport
      if (followToday !== undefined) p.followToday = followToday
      if (mode === 'source') {
        if (todaySetting(previous) !== todaySetting(updated)) p.followToday = false
        if (p.groups) reconcileRows(p.groups, previous, updated)
      } else if (modal && 'remove' in modal && p.groups) {
        const index = previous.rows.findIndex((row) => row.includes(modal.remove))
        if (index >= 0 && previous.rows[index].length === 1)
          removeRowIndex(p.groups, index, updated.rows.length < previous.rows.length)
      } else if (group !== undefined && modal && 'kind' in modal && modal.kind === 'bar') {
        const index = modal.bar
          ? previous.rows.findIndex((row) => row.includes(modal.bar!))
          : updated.rows.length - 1
        if (index < 0) throw Error('The chart changed. Try opening the activity again.')
        groupActivity(p, index, group)
      }
      if (p.viewport && modal && 'kind' in modal) {
        const { viewport } = chartView(updated, axis, p.viewport)
        if (modal.kind === 'bar') {
          const row = modal.bar ?? modal.after
          const index = row ? previous.rows.findIndex((r) => r.includes(row)) : updated.rows.length - 1
          const interval = modal.bar
            ? previous.rows[index].indexOf(modal.bar)
            : updated.rows[index].length - 1
          const bar = updated.rows[index][interval]
          p.viewport = revealInterval(viewport, updated, bar.start, bar.end)
        } else if (modal.kind === 'rule' && updated.rules.length >= previous.rules.length) {
          const rule =
            updated.rules[modal.rule ? previous.rules.indexOf(modal.rule) : updated.rules.length - 1]
          p.viewport = revealInterval(viewport, updated, rule.slot)
        }
        revealedEnd = p.viewport.end < viewport.end
      }
      p.source = next
      delete p.draft
    })
    if ((extended || revealedEnd) && mode !== 'source') scrollAfterExtend((count) => count + 1)
  }
  function run(action: () => void) {
    try {
      action()
      warn('')
    } catch (e) {
      warn(message(e))
    }
  }
  function switchView(view: View) {
    if (mode !== 'source' && view === 'source') editorBase.current = applied
    if (mode === 'source' && plan.draft !== undefined && view !== 'source') {
      if (!chart) {
        warn('Fix the source or discard the draft before switching views.')
        return
      }
      commit(source)
    }
    setMode(view)
    warn('')
  }
  async function importFile(file: File) {
    try {
      const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(await file.arrayBuffer())
      parseTex(text)
      dialog({ file: text, name: file.name.replace(/\.tex$/i, '') })
    } catch (e) {
      fileMessage(message(e))
      dialog('importError')
    }
  }
  const ops: Operations | undefined =
    mode === 'source' || !chart
      ? undefined
      : {
          editBar: (bar) => dialog({ kind: 'bar', bar }),
          editRule: (rule) => dialog({ kind: 'rule', rule }),
          editDivider: (bar) => dialog({ kind: 'divider', bar }),
          append: (after) => dialog({ kind: 'bar', after }),
          move: (row, dir) => run(() => commit(reorderRow(chart, plan.groups ?? [], row, dir))),
          swap: (row, target) =>
            run(() => {
              if (rowGroup(plan.groups, row) !== rowGroup(plan.groups, target)) return
              const source = swapRows(chart, row, target)
              if (source !== chart.source) commit(source)
            }),
          toggleGroup: (id) =>
            mutate((p) => {
              const g = p.groups?.find((group) => group.id === id)
              if (g) g.folded = !g.folded
            }),
          editGroup: (id) => dialog({ group: id }),
          moveGroup: (id, dir) => changePlan((p) => reorderGroup(p.groups ?? [], id, dir)),
          addInGroup: (id) => dialog({ kind: 'bar', inGroup: id }),
          place: (b, start, end) => run(() => commit(updateBar(chart, b, { start, end }))),
          placeRule: (rule, slot) => run(() => commit(updateRule(chart, rule, { slot }))),
          remove: (remove) => dialog({ remove }),
          today: () => dialog({ kind: 'today' }),
        }
  const monthChart = layer !== 'monthly' && ops ? chart : undefined
  const visible = monthChart && chartView(monthChart, axis, plan.viewport)
  const range =
    visible &&
    mode === 'timeline' &&
    axis?.unit === 'month' &&
    (visible.viewport.start || visible.viewport.end) &&
    monthChart &&
    monthChart.caption === `${slotLabel(axis, monthChart.first)} -- ${slotLabel(axis, monthChart.last)}`
      ? `${slotLabel(axis, visible.bounds.first)} – ${slotLabel(axis, visible.bounds.last)}`
      : undefined
  const nextYear = visible && revealLastYear(visible.viewport)
  const hint = monthChart && !nextYear ? extensionHint(monthChart, axis) : undefined
  const onExtend =
    monthChart && !hint
      ? () =>
          run(() => {
            if (!nextYear) return commit(extendMonths(monthChart))
            changePlan((p) => {
              p.viewport = nextYear
            })
            scrollAfterExtend((n) => n + 1)
          })
      : undefined
  const modal = typeof popup === 'object' ? popup : null
  const month =
    layer === 'monthly' ? (plan.calendarMonth ?? (axis?.unit === 'day' ? axis.start : undefined)) : undefined
  const editedBar = modal && 'kind' in modal && modal.kind === 'bar' ? modal.bar : undefined
  const groupId =
    modal && 'inGroup' in modal && typeof modal.inGroup === 'string'
      ? modal.inGroup
      : editedBar && chart
        ? rowGroup(
            plan.groups,
            chart.rows.findIndex((row) => row.includes(editedBar)),
          )?.id
        : undefined
  return (
    <div
      ref={root}
      className={`plans ${expanded ? 'chart-expanded' : ''} ${reading ? 'reading' : ''}`}
      data-chart-theme={data.chartTheme ?? 'light'}
    >
      {expanded && (
        <header className="reader-strip no-print">
          <div>
            <strong>{titles[layer]}</strong>
            {plan.name !== titles[layer] && <span>{plan.name}</span>}
          </div>
          {mode === 'timeline' && (
            <button
              onClick={() => {
                showTools(!tools)
                root.current?.scrollTo({ top: 0 })
              }}
            >
              {tools ? <BookOpen /> : <Pencil />}
              {tools ? 'Read plans' : 'Show tools'}
            </button>
          )}
          {mode !== 'table' && chartSwitch}
          <IconButton name="Exit full screen" onClick={toggleScreen}>
            <Minimize />
          </IconButton>
        </header>
      )}
      <div className="spread page-heading" ref={heading} tabIndex={-1}>
        <div>
          <div className="eyebrow">
            {layer === 'vision' ? 'Years ahead' : layer === 'projects' ? 'Months ahead' : 'Days ahead'}
          </div>
          <h1>{titles[layer]}</h1>
        </div>
        <div className="actions no-print">
          <button onClick={() => jumpTo(history.current)}>
            <History />
            History
          </button>
          <button
            onClick={() => dialog('snapshot')}
            disabled={plan.draft !== undefined}
            title={plan.draft !== undefined ? 'Apply or discard your draft first' : undefined}
          >
            <Camera />
            Save snapshot
          </button>
          {!expanded && (
            <div className="actions">
              {layer === 'monthly' && (
                <button className="primary" disabled={!ops} onClick={() => dialog({ group: '' })}>
                  <ListPlus /> New group
                </button>
              )}
              <button
                className="primary"
                disabled={layer === 'vision' ? plan.draft !== undefined : !ops}
                onClick={() => {
                  if (layer === 'vision') guide()
                  else if (layer === 'projects') dialog({ group: '' })
                  else dialog({ kind: 'bar' })
                }}
                title={
                  plan.draft !== undefined
                    ? 'Apply or discard your draft first'
                    : layer === 'vision'
                      ? 'Start guided setup with a goal'
                      : undefined
                }
              >
                <Plus />
                {createLabel[layer]}
              </button>
            </div>
          )}
        </div>
      </div>
      {examples && !expanded && mode !== 'source' && (
        <ExampleGroups
          layer={layer}
          month={examples.month}
          table={mode === 'table'}
          dismiss={() => {
            examples.dismiss()
            jumpTo(heading.current)
          }}
        />
      )}
      <section className="card chart-card">
        {reading && <h2 className="paper-title no-print">{plan.name} · Current</h2>}
        <div className="spread chart-title">
          <div className="plan-select">
            {month && <MonthPicker month={month} key={month} />}
            {(!month || !plan.managed || plan.name !== monthLabel(month)) && plan.name !== titles[layer] && (
              <strong className="sheet-title">{plan.name}</strong>
            )}
            {plan.name === titles[layer] && !month ? (
              <button className="link no-print" onClick={() => dialog('settings')}>
                <Settings2 /> Plan settings
              </button>
            ) : (
              <IconButton name="Plan settings" onClick={() => dialog('settings')}>
                <Settings2 />
              </IconButton>
            )}
          </div>
          <div className="segment no-print">
            {(Object.keys(views) as View[]).map((k) => {
              const { label, icon: Icon } = views[k]
              return (
                <button key={k} aria-pressed={mode === k} onClick={() => switchView(k)}>
                  <Icon />
                  {label}
                </button>
              )
            })}
          </div>
          {!expanded && mode !== 'table' && chartSwitch}
          {!expanded && (
            <IconButton
              name="Full screen"
              className="toggle-fullscreen chart-display no-print"
              disabled={saveFailed}
              onClick={toggleScreen}
            >
              <Maximize />
            </IconButton>
          )}
        </div>
        <div className="toolbar no-print">
          {mode === 'source' ? (
            <>
              <button className="primary" onClick={() => switchView('timeline')} disabled={!chart}>
                <ChartGantt />
                Apply & view
              </button>
              <button disabled={plan.draft === undefined} onClick={() => dialog('discard')}>
                Discard draft
              </button>
              <small>{plan.draft === undefined ? 'Current source' : 'Editing a local draft'}</small>
            </>
          ) : (
            <>
              {(layer !== 'monthly' || expanded) && (
                <button className={expanded ? 'primary' : undefined} onClick={() => dialog({ kind: 'bar' })}>
                  <Plus /> Add activity
                </button>
              )}
              {expanded && layer === 'monthly' && (
                <button onClick={() => dialog({ group: '' })}>
                  <ListPlus /> New group
                </button>
              )}
              <button onClick={() => dialog({ kind: 'divider' })}>
                <Minus /> Add divider
              </button>
              <button
                onClick={() => dialog({ kind: 'rule' })}
                title="Add a dated line with a label and color"
              >
                <Flag />
                Milestone
              </button>
              {mode === 'timeline' && !!chart?.rules.length && (
                <button aria-pressed={showMilestones} onClick={() => setShowMilestones(!showMilestones)}>
                  {showMilestones ? <Eye /> : <EyeOff />} Show milestones
                </button>
              )}
              {mode === 'table' && onExtend && (
                <button className="extend-plan" onClick={onExtend}>
                  <Plus />
                  Extend a year
                </button>
              )}
              <HistoryButtons scope="chart" undo={undoEdit} redo={redoEdit} />
            </>
          )}
          <span className="grow" />
          <input
            hidden
            type="file"
            accept=".tex,text/plain"
            ref={picker}
            onChange={(e) => {
              const f = e.target.files?.[0]
              e.target.value = ''
              if (f) void importFile(f)
            }}
          />
          <button className="link" onClick={() => picker.current?.click()}>
            <FileUp />
            Import .tex
          </button>
          <button
            className="link"
            onClick={() =>
              download(
                `${sanitizedFilename(plan.name)}${plan.draft !== undefined ? '-draft' : ''}.tex`,
                source,
              )
            }
          >
            <Download />
            Export .tex
          </button>
          {mode !== 'source' && (
            <IconButton name="Print plan" onClick={() => print(false)}>
              <Printer />
            </IconButton>
          )}
        </div>
        <ErrorLine error={warning} />
        {mode === 'source' && (
          <div className="source-area">
            <p>
              Live preview of one <code>pgfgantt</code> chart. Styles and custom macros stay in the file; this
              preview doesn’t run TeX. Ctrl / ⌘ + Enter applies changes.
            </p>
            <Latex
              key={editorKey}
              text={source}
              apply={() => switchView('timeline')}
              change={(text) => {
                warn('')
                mutate((p) => {
                  if (applied === text) delete p.draft
                  else p.draft = text
                })
              }}
            />
            <h3>Preview</h3>
          </div>
        )}
        <ErrorLine error={preview.error} />
        {chart && (
          <>
            {mode === 'table' ? (
              <ChartTable {...{ chart, axis, ops }} groups={plan.groups} />
            ) : (
              <Timeline
                chart={chart}
                axis={axis}
                groups={mode === 'source' && plan.draft !== undefined ? undefined : plan.groups}
                showMilestones={mode === 'source' || showMilestones}
                viewport={mode === 'source' ? undefined : plan.viewport}
                saveViewport={
                  mode === 'source'
                    ? undefined
                    : (vp) =>
                        mutate((p) => {
                          p.viewport = vp
                        })
                }
                ops={reading ? undefined : ops}
                onExtend={reading ? undefined : onExtend}
                scrollToEnd={scrollToEnd}
              />
            )}
            <ChartNotes chart={chart} range={range} />
            {!chart.rows.length && mode !== 'source' && (
              <div className="plan-empty no-print">
                <p>{prompts[layer]}</p>
                <button className="link" onClick={() => dialog({ kind: 'bar' })}>
                  <Plus />
                  Add the first activity
                </button>
              </div>
            )}
          </>
        )}
      </section>
      {hint && <p className="hint chart-foot no-print">{hint}</p>}
      <OtherSheets plan={plan} month={month} />
      <section className="history inline-history" aria-label="Planning history" ref={history} tabIndex={-1}>
        <Versions plan={plan} back={() => jumpTo(heading.current)} print={() => print(true)} />
      </section>
      {chart && modal && 'group' in modal && (
        <GroupEditor
          plan={plan}
          chart={chart}
          group={plan.groups?.find((g) => g.id === modal.group)}
          close={close}
          save={(name, rows, color) => {
            changePlan((p) => putGroup(p, modal.group, name, rows, color))
            close()
          }}
          remove={() => {
            changePlan((p) => {
              p.groups = p.groups?.filter((g) => g.id !== modal.group)
            })
            close()
          }}
        />
      )}
      {popup === 'settings' && <PlanSettings plan={plan} editToday={ops?.today} close={close} />}
      {chart && modal && 'kind' in modal && modal.kind === 'divider' && (
        <DividerEditor chart={chart} bar={modal.bar} close={close} commit={commit} />
      )}
      {popup === 'snapshot' && <SaveSnapshot plan={plan} close={close} />}
      {popup === 'importError' && (
        <Modal title="Could not import this chart" close={close}>
          <ErrorLine error={fileError} />
          <p>
            Select a single figure or document containing a <code>ganttchart</code> with numeric slots. Master
            files that just reference other files are not expanded.
          </p>
          <footer>
            <button onClick={close}>Close</button>
          </footer>
        </Modal>
      )}
      {popup === 'discard' && (
        <Confirm
          title="Discard this draft?"
          detail="Return to the last applied source. Draft edits will be lost."
          action="Discard"
          confirm={() => {
            mutate((p) => {
              delete p.draft
            })
            editorBase.current = applied
            bumpKey((k) => k + 1)
            warn('')
            close()
          }}
          close={close}
        />
      )}
      {modal && 'file' in modal && (
        <NewPlan layer={layer} source={modal.file} fileName={modal.name} close={close} />
      )}
      {chart && modal && 'kind' in modal && modal.kind !== 'divider' && (
        <IntervalEditor
          chart={chart}
          axis={axis}
          change={modal}
          layer={layer}
          followToday={plan.followToday}
          groups={plan.groups}
          groupId={groupId}
          commit={commit}
          duplicate={(bar) => {
            const next = duplicateBar(chart, bar)
            const added = parseTex(next).rows.length - 1
            if (added !== chart.rows.length) throw Error('Could not add a separate activity row.')
            changePlan((p) => {
              p.source = next
              if (groupId) groupActivity(p, added, groupId)
            })
          }}
          remove={(remove) => dialog({ remove })}
          close={close}
        />
      )}
      {chart && modal && 'remove' in modal && (
        <Confirm
          title={modal.remove.separator ? 'Delete divider?' : 'Delete interval?'}
          detail={
            modal.remove.separator
              ? 'Only the divider will be removed. The activities and saved snapshots won’t change.'
              : labelContinuation(chart, modal.remove)
                ? 'The activity name will be kept on the next remaining interval in this row. Existing snapshots won’t change.'
                : 'Only this interval will be removed. Existing snapshots will stay in history.'
          }
          action="Delete"
          close={close}
          confirm={() => {
            close()
            run(() => commit(removeBar(chart, modal.remove, true)))
          }}
        />
      )}
    </div>
  )
}
