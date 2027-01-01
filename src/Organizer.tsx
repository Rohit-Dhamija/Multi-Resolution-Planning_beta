import { useId, useState } from 'react'
import { ChevronLeft, ChevronRight, Pencil, Trash2 } from 'lucide-react'
import { iso, monthLabel, shiftMonth, validDay } from './calendar.ts'
import { ensureMonth } from './guidedEntry.ts'
import { activitySuggestions, namedGroup, rowGroup } from './groups.ts'
import { nextGroupColor, type GroupColor } from './groupColors.ts'
import { GroupColors } from './GroupPicker.tsx'
import { axisFor } from './horizons.ts'
import { message } from './portable.ts'
import { parseTex, type Chart } from './tex.ts'
import { Timeline } from './Timeline.tsx'
import { ErrorLine, IconButton, Modal, Submit, usePlanner, type Close } from './ui.tsx'
import { workingSource, type Plan, type PlanGroup } from './workspace.ts'

export function GroupEditor({
  plan,
  chart,
  group,
  save,
  remove,
  close,
}: Close & {
  plan: Plan
  chart: Chart
  group?: PlanGroup
  save: (name: string, rows: number[], color: GroupColor) => void
  remove: () => void
}) {
  const { data } = usePlanner()
  const list = useId()
  const [objectives] = useState(() =>
    plan.layer === 'projects'
      ? activitySuggestions(data.plans, 'vision').filter((g) => !namedGroup(plan.groups ?? [], g.name))
      : [],
  )
  const goals = [...new Set(objectives.map((g) => g.name))]
  const [name, setName] = useState(group?.name ?? '')
  const [chosenColor, setColor] = useState<GroupColor>()
  const matches = objectives.filter((g) => g.name === name.trim())
  const inherited = matches.length === 1 ? matches[0].color : undefined
  const color = chosenColor ?? (group ? (group.color ?? 'blue') : (inherited ?? nextGroupColor(plan.groups)))
  const [rows, choose] = useState(group?.rows ?? [])
  const clash = namedGroup(plan.groups ?? [], name)
  const duplicate = clash && clash.id !== group?.id && name.trim() !== group?.name
  const activities = chart.rows.flatMap((row, i) => {
    if (!row.length || row.every((b) => b.separator)) return []
    const label =
      row
        .map((b) => b.label)
        .filter(Boolean)
        .join(' · ') || `Activity ${i + 1}`
    return [{ i, label }]
  })
  return (
    <Modal title={group ? 'Edit group' : 'New group'} close={close}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (name.trim() && !duplicate) save(name, rows, color)
        }}
      >
        <label>
          Group name
          <input
            data-first
            required
            list={goals.length ? list : undefined}
            value={name}
            placeholder={goals.length ? 'Choose a long-term goal or enter a name' : 'e.g. Personal growth'}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        {!!goals.length && (
          <datalist id={list}>
            {goals.map((goal) => (
              <option key={goal} value={goal} />
            ))}
          </datalist>
        )}
        {duplicate && <ErrorLine error="This chart already has a group with that name." />}
        <GroupColors value={color} change={setColor} />
        {activities.length > 0 ? (
          <fieldset className="group-members">
            <legend>Activities</legend>
            {activities.map(({ i, label }) => {
              const current = rowGroup(plan.groups, i)
              return (
                <label key={i}>
                  <input
                    type="checkbox"
                    checked={rows.includes(i)}
                    onChange={(e) => choose(e.target.checked ? [...rows, i] : rows.filter((n) => n !== i))}
                  />
                  <span>
                    {label}
                    {current && current !== group && <small> · From {current.name}</small>}
                  </span>
                </label>
              )
            })}
          </fieldset>
        ) : (
          <p>Use the + beside the group to add its first activity.</p>
        )}
        <p className="hint">All groups share one timeline. Removing a group keeps its activities.</p>
        <Submit
          close={close}
          label={group ? 'Save group' : 'Create group'}
          disabled={!name.trim() || !!duplicate}
          extra={
            group && (
              <button className="link delete" type="button" onClick={remove}>
                <Trash2 />
                Remove group
              </button>
            )
          }
        />
      </form>
    </Modal>
  )
}

export function MonthPicker({ month }: { month: string }) {
  const { edit, navigate, clock } = usePlanner()
  const [value, setValue] = useState(month)
  const [error, setError] = useState('')
  function go(key: string) {
    if (!validDay(key + '-01')) return
    try {
      let id = ''
      edit((w) => {
        id = ensureMonth(w, key, iso(clock)).id
      })
      navigate('monthly', id)
      setError('')
    } catch (err) {
      setError(message(err))
    }
  }
  return (
    <div className="month-nav">
      <form
        className="month-picker no-print"
        onSubmit={(e) => {
          e.preventDefault()
          go(value)
        }}
      >
        <IconButton
          name="Previous month"
          disabled={month === '0001-01'}
          onClick={() => go(shiftMonth(month, -1))}
        >
          <ChevronLeft />
        </IconButton>
        <input
          type="month"
          required
          min="0001-01"
          max="9999-12"
          value={value}
          aria-label="Month"
          onChange={(e) => setValue(e.target.value)}
        />
        {value !== month && (
          <button className="link" type="submit">
            Open month
          </button>
        )}
        <IconButton name="Next month" disabled={month === '9999-12'} onClick={() => go(shiftMonth(month, 1))}>
          <ChevronRight />
        </IconButton>
      </form>
      <strong className="print-month">{monthLabel(month)}</strong>
      <ErrorLine error={error} />
    </div>
  )
}

// Preserve separately authored charts and backups without requiring new
// goals to be split between hidden plan selectors.
export function OtherSheets({ plan, month }: { plan: Plan; month?: string }) {
  const { data, navigate } = usePlanner()
  const [opened, setOpened] = useState<string[]>([])
  const other = data.plans.filter(
    (p) =>
      p.id !== plan.id &&
      p.layer === plan.layer &&
      (!month || !p.managed || !p.calendarMonth || p.calendarMonth === month),
  )
  if (!other.length) return null
  return (
    <section className="other-sheets no-print" aria-label="Other working charts">
      {other.map((p) => {
        const open = opened.includes(p.id)
        const chart = open ? parseTex(workingSource(p)) : null
        return (
          <article className="card" key={p.id}>
            <div className="spread">
              <button
                className="link"
                aria-expanded={open}
                onClick={() => setOpened(open ? opened.filter((id) => id !== p.id) : [...opened, p.id])}
              >
                <ChevronRight />
                {p.name}
                {p.draft !== undefined ? ' · draft' : ''}
              </button>
              <button className="link" onClick={() => navigate(p.layer, p.id)}>
                <Pencil />
                Edit this chart
              </button>
            </div>
            {chart && (
              <Timeline chart={chart} axis={axisFor(p.layer, chart, p.calendarMonth)} groups={p.groups} />
            )}
          </article>
        )
      })}
    </section>
  )
}
