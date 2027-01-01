import { useState, type FormEvent } from 'react'
import { CalendarDays, Copy, Trash2 } from 'lucide-react'
import { dateLabel, iso, monthGap, validDay } from './calendar.ts'
import {
  extendMonths,
  intervalBounds,
  slotKey,
  slotLabel,
  slotOnChart,
  titles,
  type Axis,
  type Layer,
} from './horizons.ts'
import {
  addBar,
  addRule,
  addSeparator,
  defaultSeparatorColor,
  milestoneColors,
  parseTex,
  removeRule,
  separatorColors,
  setToday,
  updateBar,
  updateRule,
  updateSeparator,
  type Bar,
  type Chart,
  type Rule,
} from './tex.ts'
import { makePlan, snapshotOf, type Plan, type PlanGroup } from './workspace.ts'
import { GroupPicker } from './GroupPicker.tsx'
import { activitySuggestions, defaultProjectGroup, type GroupChoice } from './groups.ts'
import { message } from './portable.ts'
import { Confirm, ErrorLine, LabeledDate, Modal, Submit, usePlanner, type Close } from './ui.tsx'

export function NewPlan({
  layer,
  close,
  source,
  fileName,
}: Close & { layer: Layer; source: string; fileName?: string }) {
  const { edit, navigate, notify } = usePlanner()
  const [name, setName] = useState(fileName ?? '')
  const [error, setError] = useState('')
  function save(e: FormEvent) {
    e.preventDefault()
    try {
      if (!name.trim()) throw Error('Give your plan a name.')
      parseTex(source)
      const p = makePlan(layer, name, source)
      edit((w) => {
        w.plans.unshift(p)
      })
      close()
      navigate(layer, p.id)
      notify('LaTeX imported as a separate plan.')
    } catch (err) {
      setError(message(err))
    }
  }
  return (
    <Modal title="Import LaTeX" eyebrow={titles[layer]} close={close}>
      <form onSubmit={save}>
        <label>
          Plan name
          <input data-first value={name} required onChange={(e) => setName(e.target.value)} />
        </label>
        <p>
          Your original file stays untouched. The visual editor reads chart commands without running LaTeX.
          The Today line stays where the file places it.
        </p>
        <ErrorLine error={error} />
        <Submit label="Import plan" close={close} />
      </form>
    </Modal>
  )
}
export function PlanSettings({ plan, editToday, close }: { plan: Plan; editToday?: () => void } & Close) {
  const { now, clock, edit, data, navigate } = usePlanner()
  const [name, setName] = useState(plan.name)
  const [confirm, setConfirm] = useState(false)
  const next = data.plans.find((p) => p.layer === plan.layer && p.id !== plan.id)
  if (confirm && next)
    return (
      <Confirm
        title="Archive this plan?"
        detail="The current chart will be saved to history and removed from your active plans. You can reopen it as a copy."
        action="Archive plan"
        close={() => setConfirm(false)}
        confirm={() => {
          edit((w) => {
            w.snapshots.unshift(snapshotOf(plan, 'Archived', now, iso(clock)))
            w.plans = w.plans.filter((p) => p.id !== plan.id)
          })
          close()
          navigate(next.layer, next.id)
        }}
      />
    )
  return (
    <Modal title="Plan settings" close={close}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          edit((w) => {
            w.plans.find((p) => p.id === plan.id)!.name = name.trim()
          })
          close()
        }}
      >
        <label>
          Plan name
          <input data-first value={name} required onChange={(e) => setName(e.target.value)} />
        </label>
        <p className="hint">This is the workspace name. The caption in your LaTeX remains independent.</p>
        <div className="today-setting">
          <button type="button" onClick={editToday} disabled={!editToday || name !== plan.name}>
            <CalendarDays /> Today line
          </button>
          <small>
            {!editToday
              ? 'Switch to Timeline or Table to edit this line.'
              : name !== plan.name
                ? 'Finish renaming the plan first.'
                : 'Set the color and automatic tracking.'}
          </small>
        </div>
        {!next && <p className="hint">Keep at least one active plan in this tab.</p>}
        {plan.draft !== undefined && (
          <p className="hint">Apply or discard the LaTeX draft before archiving.</p>
        )}
        <Submit
          close={close}
          label="Rename"
          disabled={!name.trim()}
          extra={
            next &&
            plan.draft === undefined && (
              <button type="button" className="link" onClick={() => setConfirm(true)}>
                Archive plan
              </button>
            )
          }
        />
      </form>
    </Modal>
  )
}

export function DividerEditor({
  chart,
  bar,
  commit,
  close,
}: Close & { chart: Chart; bar?: Bar; commit: (source: string) => void }) {
  const initialColor = bar?.fill ?? defaultSeparatorColor
  const [color, setColor] = useState(initialColor)
  const [error, setError] = useState('')
  function save(e: FormEvent) {
    e.preventDefault()
    try {
      const source = bar ? updateSeparator(chart, bar, color) : addSeparator(chart, color)
      if (source !== chart.source) commit(source)
      close()
    } catch (err) {
      setError(message(err))
    }
  }
  return (
    <Modal title={bar ? 'Edit divider' : 'Add divider'} close={close}>
      <form onSubmit={save}>
        <label>
          Divider color
          <select data-first value={color} onChange={(e) => setColor(e.target.value)}>
            {!separatorColors.includes(initialColor) && (
              <option value={initialColor}>Keep existing color ({initialColor})</option>
            )}
            {separatorColors.map((ink) => (
              <option key={ink} value={ink}>
                {ink === defaultSeparatorColor ? 'Slate' : ink[0].toUpperCase() + ink.slice(1)}
              </option>
            ))}
          </select>
        </label>
        {!bar && (
          <p className="hint">
            Adds a thin line after the ungrouped rows. Use the row arrows in Timeline to move it.
          </p>
        )}
        <ErrorLine error={error} />
        <Submit label={bar ? 'Save changes' : 'Add divider'} close={close} />
      </form>
    </Modal>
  )
}

export function SaveSnapshot({ plan, close }: { plan: Plan } & Close) {
  const { now, clock, edit, notify } = usePlanner()
  const [note, setNote] = useState('')
  const [date, setDate] = useState(now)
  return (
    <Modal title="Save snapshot" close={close}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (!validDay(date)) return
          edit((w) => w.snapshots.unshift(snapshotOf(plan, note, date, iso(clock))))
          close()
          notify('Snapshot saved to history.')
        }}
      >
        <p>
          Keep a dated copy of <strong>{plan.name}</strong>, including its current Today line. Later edits
          won’t change it.
        </p>
        <LabeledDate name="Snapshot date" date={date} onChange={setDate} />
        <label>
          What changed? (optional)
          <textarea data-first rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
        <Submit label="Save snapshot" close={close} />
      </form>
    </Modal>
  )
}

export type Change =
  { kind: 'bar'; bar?: Bar; after?: Bar } | { kind: 'rule'; rule?: Rule } | { kind: 'today' }
export function IntervalEditor({
  close,
  change,
  chart,
  axis,
  layer,
  followToday = false,
  groups = [],
  groupId,
  commit,
  duplicate,
  remove,
}: Close & {
  change: Change
  chart: Chart
  axis: Axis
  layer: Layer
  followToday?: boolean
  groups?: PlanGroup[]
  groupId?: string
  commit: (source: string, followToday?: boolean, group?: GroupChoice) => void
  duplicate: (b: Bar) => void
  remove: (b: Bar) => void
}) {
  const { now, clock, data } = usePlanner()
  const b = change.kind === 'bar' ? change.bar : undefined
  const extra = change.kind === 'bar' ? change.after : undefined
  const rule = change.kind === 'rule' ? change.rule : undefined
  const todayLine = change.kind === 'today'
  const item = b ?? rule
  const title = todayLine
    ? 'Today line'
    : change.kind === 'rule'
      ? rule
        ? 'Edit milestone'
        : 'Add milestone'
      : extra
        ? 'Add another interval'
        : b
          ? 'Edit interval'
          : 'Add activity'
  // The planner's starting date can be later than the actual local date.
  const today = iso(clock)
  const actual = slotOnChart(axis, todayLine ? today : now, chart)
  const row = extra ? chart.rows.find((row) => row.includes(extra)) : undefined
  function freeSlot() {
    if (!extra || !row) return
    for (let i = 1; i <= chart.last - chart.first + 1; i++) {
      const n = chart.first + ((extra.end + i - chart.first) % (chart.last - chart.first + 1))
      if (row.every((t) => n < t.start || n > t.end)) return n
    }
  }
  const [automatic, setAutomatic] = useState(todayLine && !!axis && followToday)
  // Only an existing fixed line (import, legacy override or authored TeX)
  // has a position to edit. New dated lines belong to Milestone.
  const fixed = todayLine && !automatic && (!axis || !followToday) && chart.today !== undefined
  const showPosition = !todayLine || fixed
  const newActivity = change.kind === 'bar' && !b && !extra
  const [seed] = useState(
    () => b?.start ?? rule?.slot ?? (todayLine ? chart.today : freeSlot()) ?? actual ?? chart.first,
  )
  const [start, setStart] = useState(seed)
  const { limit, autoEnd } = intervalBounds(chart, axis, start, newActivity ? layer : undefined)
  const [enteredEnd, setEnd] = useState<number>()
  const end = enteredEnd ?? b?.end ?? autoEnd ?? seed
  const through = change.kind === 'bar' ? Math.max(start, end) : start
  const large = chart.last - chart.first > 360
  const [monthPicker, showPicker] = useState(large && axis?.unit === 'month')
  const [label, setLabel] = useState(item?.label ?? '')
  const [progress, setProgress] = useState(b?.progress?.toString() ?? '')
  const ink = todayLine ? chart.todayColor : rule?.color
  const initialColor = todayLine || rule ? (ink && milestoneColors.includes(ink) ? ink : '') : 'black'
  const [color, setColor] = useState(initialColor)
  const canGroup = change.kind === 'bar' && !extra && !b?.separator
  const [goals] = useState(() =>
    canGroup && layer === 'projects' ? activitySuggestions(data.plans, 'vision') : [],
  )
  const [group, setGroup] = useState<GroupChoice>(
    () => groupId ?? (!b && layer === 'projects' ? defaultProjectGroup(groups, goals) : ''),
  )
  const [error, setError] = useState('')
  const [confirm, setConfirm] = useState(false)
  function apply(action: () => void) {
    try {
      action()
      close()
    } catch (e) {
      setConfirm(false)
      setError(message(e))
    }
  }
  function tryPatch(patch: () => string, follow?: boolean) {
    apply(() => {
      const membership = canGroup && (!b || group !== (groupId ?? '')) ? group : undefined
      const source = patch()
      if (!todayLine || source !== chart.source || follow !== undefined) commit(source, follow, membership)
    })
  }
  function save(e: FormEvent) {
    e.preventDefault()
    // A temporarily unrecognized calendar need not lose its tracking preference
    // just because its line was recolored.
    const tracking =
      todayLine && automatic !== followToday && (axis || (fixed && start !== chart.today))
        ? automatic
        : undefined
    tryPatch(() => {
      // Extend and edit in one commit. Re-parsing changes object identity, not
      // row/command order; position distinguishes repeated and blank labels.
      const target = showPosition && through > chart.last ? parseTex(extendMonths(chart, through)) : chart
      if (todayLine) return setToday(target, automatic ? actual : fixed ? start : null, color || undefined)
      const barInTarget = (bar: Bar) =>
        target === chart ? bar : target.rows.flat()[chart.rows.flat().indexOf(bar)]
      const text = label.trim()
      if (change.kind === 'rule')
        return rule
          ? updateRule(target, target.rules[chart.rules.indexOf(rule)], {
              slot: start,
              color: color || undefined,
              ...(text !== rule.label ? { label: text } : {}),
            })
          : addRule(target, text, start, color)
      const percent = progress === '' ? undefined : Number(progress)
      if (b)
        return updateBar(target, barInTarget(b), {
          start,
          end,
          ...(text !== b.label ? { label: text } : {}),
          ...(percent !== b.progress ? { progress: percent ?? null } : {}),
        })
      return addBar(target, text, start, end, extra && barInTarget(extra), percent)
    }, tracking)
  }
  function slotField(name: string, n: number, set: (s: number) => void) {
    // Include a suggested later end in the dropdown, without changing the calendar until save.
    const lastOption = autoEnd === undefined ? chart.last : Math.max(chart.last, n)
    return (
      <label>
        {name}
        {monthPicker && axis?.unit === 'month' ? (
          <input
            required
            aria-label={name}
            type="month"
            min={axis.start}
            max={slotKey(axis, limit)}
            value={Number.isFinite(n) ? slotKey(axis, n) : ''}
            onChange={(e) => {
              const value = e.target.value
              set(validDay(`${value}-01`) ? monthGap(axis.start, value) + 1 : NaN)
            }}
          />
        ) : large ? (
          <input
            required
            aria-label={name}
            type="number"
            min={chart.first}
            max={chart.last}
            value={Number.isFinite(n) ? n : ''}
            onChange={(e) => set(e.target.valueAsNumber)}
          />
        ) : (
          <select
            aria-label={name}
            value={Number.isFinite(n) ? n : ''}
            onChange={(e) => set(Number(e.target.value))}
          >
            {Array.from({ length: lastOption - chart.first + 1 }, (_, i) => chart.first + i).map((v) => (
              <option key={v} value={v}>
                {slotLabel(axis, v)}
              </option>
            ))}
          </select>
        )}
        {axis && n >= chart.first && n <= limit && <small>Slot {n}</small>}
      </label>
    )
  }
  function todayHint() {
    if (!axis) return 'Automatic tracking needs a recognized calendar. Use Milestone for other lines.'
    if (fixed) return 'This line has a fixed position. Turn on tracking to use your computer’s date instead.'
    if (!automatic) return 'The Today line will stay hidden. Use Milestone for a line on another date.'
    if (actual === null)
      return `Your computer’s date, ${dateLabel(today)}, is outside this chart. No line is shown.`
    return `Follows your computer’s local date, ${dateLabel(today)}. Snapshots stay fixed.`
  }
  if (confirm && rule)
    return (
      <Confirm
        title="Delete milestone?"
        detail="Only this vertical rule will be removed."
        action="Delete milestone"
        confirm={() => tryPatch(() => removeRule(chart, rule))}
        close={() => setConfirm(false)}
      />
    )
  return (
    <Modal title={title} close={close}>
      <form onSubmit={save}>
        {todayLine ? (
          <>
            <label>
              <span className="actions">
                <input
                  type="checkbox"
                  data-first={axis ? true : undefined}
                  checked={automatic}
                  disabled={!axis}
                  onChange={(e) => setAutomatic(e.target.checked)}
                />
                Follow today automatically
              </span>
            </label>
            <p className="hint" aria-live="polite">
              {todayHint()}
            </p>
          </>
        ) : (
          <label>
            {change.kind === 'bar' ? 'Activity name' : 'Label'}
            {!newActivity ? ' (optional)' : ''}
            <input
              data-first
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              required={newActivity}
              placeholder={
                extra
                  ? 'Leave blank to continue the row'
                  : change.kind === 'rule'
                    ? 'e.g. Interview or presentation'
                    : 'e.g. Learn a new skill or rehearse a talk'
              }
            />
          </label>
        )}
        {item && item.rawLabel !== item.label && (
          <p className="hint">
            Changing the label replaces its LaTeX formatting with plain text. Edit the source to keep custom
            styling.
          </p>
        )}
        <div className="field-pair">
          {showPosition &&
            slotField(change.kind === 'bar' ? 'Start' : 'Position', start, (n) => {
              setStart(n)
              if (autoEnd === undefined && (n > end || !Number.isFinite(end))) setEnd(n)
            })}
          {change.kind === 'bar' && slotField('End', end, setEnd)}
          {change.kind !== 'bar' && (
            <label>
              {todayLine ? 'Today color' : 'Milestone color'}
              <select value={color} onChange={(e) => setColor(e.target.value)}>
                {!initialColor && <option value="">Keep existing color</option>}
                {milestoneColors.map((ink) => (
                  <option key={ink} value={ink}>
                    {ink[0].toUpperCase() + ink.slice(1)}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        {showPosition && limit > chart.last && (
          <p className="hint">
            {through > chart.last && through <= limit
              ? `Saving extends this plan through ${slotLabel(axis, through)}.`
              : monthPicker
                ? `Choose a month after ${slotLabel(axis, chart.last)} to extend this plan when you save.`
                : `Plan ends ${slotLabel(axis, chart.last)}.`}{' '}
            {!monthPicker && (
              <button type="button" className="link" onClick={() => showPicker(true)}>
                Choose a later month
              </button>
            )}
          </p>
        )}
        {change.kind === 'bar' && (
          <div className="field-pair">
            <label>
              Progress (%) · optional
              <input
                type="number"
                min={0}
                max={100}
                step="any"
                placeholder="Not set"
                value={progress}
                onChange={(e) => setProgress(e.target.value)}
              />
            </label>
          </div>
        )}
        {canGroup && (
          <>
            <GroupPicker
              groups={groups}
              goals={goals}
              value={group}
              change={setGroup}
              optional={layer === 'monthly'}
            />
            {b && (groups.length > 0 || group) && <small>Grouping applies to the whole activity row.</small>}
          </>
        )}
        <ErrorLine error={error} />
        <Submit
          close={close}
          label={todayLine || item ? 'Save changes' : title}
          disabled={newActivity && !label.trim()}
          extra={
            item ? (
              <>
                <button
                  type="button"
                  className="link delete"
                  onClick={() => (b ? remove(b) : setConfirm(true))}
                >
                  <Trash2 />
                  Delete
                </button>
                {b && !b.separator && (
                  <button
                    type="button"
                    className="link"
                    title="Copy the saved interval to a new row"
                    onClick={() => apply(() => duplicate(b))}
                  >
                    <Copy />
                    Duplicate
                  </button>
                )}
              </>
            ) : fixed ? (
              <button
                type="button"
                className="link"
                onClick={() => tryPatch(() => setToday(chart, null), false)}
              >
                Hide line
              </button>
            ) : null
          }
        />
      </form>
    </Modal>
  )
}
