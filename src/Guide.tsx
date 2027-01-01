import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  BriefcaseBusiness,
  CalendarRange,
  Check,
  Compass,
  Layers,
  ListTodo,
  Moon,
  UsersRound,
} from 'lucide-react'
import { iso, monthOf, shortMonth, validDay } from './calendar.ts'
import {
  addDayEntry,
  addGuidedEntry,
  addVisionGoal,
  workingMonth,
  byMonth,
  dateError,
  defaultThrough,
  setupEntries,
  type Entry,
} from './guidedEntry.ts'
import { GroupColors, GroupPicker } from './GroupPicker.tsx'
import { nextGroupColor, type GroupColor } from './groupColors.ts'
import {
  activitySuggestions,
  defaultProjectGroup,
  groupChoiceError,
  namedGroup,
  suggestedGroup,
  withPendingActivity,
  type GroupChoice,
  type Suggestion,
} from './groups.ts'
import { layers, titles } from './horizons.ts'
import { message } from './portable.ts'
import { Landscape } from './Scenery.tsx'
import { Confirm, ErrorLine, Modal, usePlanner, type Close } from './ui.tsx'
import { makeTask, type Page, type Plan, type PlanGroup } from './workspace.ts'
import './guide.css'

const pages = [...layers, 'daily'] as const
const fields = {
  vision: {
    icon: Compass,
    prompt: 'Think three years ahead. What would you like to be different in your life?',
    label: 'What’s one thing you need to accomplish to get there?',
    career: 'Find a job that fits my strengths',
    growth: 'Build a social life',
  },
  projects: {
    icon: Layers,
    prompt: 'What project could move you closer over the next six months?',
    label: 'Your project',
    career: 'Develop the skills I need for my target role',
    growth: 'Make one new friend',
  },
  monthly: {
    icon: CalendarRange,
    prompt: 'What would you like to do in the next month?',
    label: 'Your monthly task',
    career: 'Finish a short course',
    growth: 'Attend a social event',
  },
  daily: {
    icon: ListTodo,
    prompt: 'What’s one small action you can take on your first day?',
    label: 'Your next task',
    career: 'Complete the first lesson',
    growth: 'Sign up for an event',
  },
}
const examples = [
  ['career', 'Career', BriefcaseBusiness],
  ['growth', 'Personal growth', UsersRound],
] as const

function EntryStep({
  page,
  entry,
  update,
  goal,
  children,
}: {
  page: Page
  entry: Entry
  update: (change: Partial<Entry>) => void
  goal?: {
    name: string
    set: (name: string) => void
    groups: PlanGroup[]
    color: GroupColor
    choose: (color: GroupColor) => void
  }
  children?: ReactNode
}) {
  const field = fields[page]
  const { name, start, end } = entry
  const list = useId()
  const matching = goal && namedGroup(goal.groups, goal.name)
  const custom =
    (!!name.trim() && !examples.some(([key]) => field[key] === name)) ||
    (!!goal?.name.trim() && !examples.some(([, label]) => label === goal.name))
  const type = byMonth(page) ? 'month' : 'date'
  const max = byMonth(page) ? '9999-12' : '9999-12-31'
  return (
    <>
      <p>{field.prompt}</p>
      {goal && (
        <>
          <label>
            Your long-term goal (optional)
            <input
              name="goal"
              autoComplete="off"
              value={goal.name}
              list={goal.groups.length ? list : undefined}
              placeholder={
                goal.groups.length
                  ? 'Name a goal or choose an existing one'
                  : 'What would you like to achieve?'
              }
              onChange={(e) => goal.set(e.target.value)}
            />
          </label>
          {goal.groups.length > 0 && (
            <datalist id={list}>
              {goal.groups.map((g) => (
                <option key={g.id} value={g.name} />
              ))}
            </datalist>
          )}
        </>
      )}
      <label>
        {field.label} (optional)
        <input
          name="entry"
          value={name}
          placeholder="Write your own, choose an example or skip"
          autoComplete="off"
          onChange={(e) => update({ name: e.target.value })}
        />
      </label>
      {name.trim() && (
        <>
          <div className="field-pair">
            <label>
              {page === 'daily' ? 'Date' : 'From'}
              <input
                name="start"
                type={type}
                min={byMonth(page) ? '0001-01' : '0001-01-01'}
                max={max}
                required
                value={start}
                onChange={(e) => {
                  const next = e.target.value
                  update({ start: next, end: entry.editedEnd ? end : defaultThrough(page, next) })
                }}
              />
            </label>
            {page !== 'daily' && (
              <label>
                Through
                <input
                  name="end"
                  type={type}
                  required
                  value={end}
                  min={start}
                  max={max}
                  onChange={(e) => update({ end: e.target.value, editedEnd: true })}
                />
              </label>
            )}
          </div>
          {page === 'monthly' &&
            validDay(start) &&
            validDay(end) &&
            !dateError(page, entry) &&
            monthOf(start) !== monthOf(end) && (
              <small>
                One bar on each calendar: {shortMonth(start)} and {shortMonth(end)}. You can edit them
                separately.
              </small>
            )}
          {children}
        </>
      )}
      {goal?.name.trim() &&
        (matching ? (
          <small>Using the existing group “{matching.name}”.</small>
        ) : (
          <GroupColors value={goal.color} change={goal.choose} />
        ))}
      <div className="guide-examples" role="group" aria-label="Optional examples">
        <div className="eyebrow">Examples</div>
        {examples.map(([key, label, Icon]) => {
          const selected = name === field[key]
          return (
            <button
              key={key}
              type="button"
              className="guide-example"
              aria-pressed={selected}
              disabled={custom}
              onClick={() => {
                goal?.set(selected ? '' : label)
                update({ name: selected ? '' : field[key] })
              }}
            >
              <span>
                <Icon />
                {label}
              </span>
              <small>{custom ? 'Example' : selected ? 'Remove' : 'Use example'}</small>
              <strong>{field[key]}</strong>
            </button>
          )
        })}
      </div>
    </>
  )
}

export function Appearance({ close }: Close) {
  const { edit } = usePlanner()
  return (
    <aside className="theme-invite" data-theme="dark" aria-label="Appearance">
      <strong>
        <Moon />
        Switch to dark mode?
      </strong>
      <div className="actions">
        <button type="button" onClick={close}>
          Keep light mode
        </button>
        <button
          type="button"
          className="primary"
          onClick={() => {
            edit((w) => {
              w.theme = 'dark'
            })
            close()
          }}
        >
          Try dark mode
        </button>
      </div>
    </aside>
  )
}

// A choice based on the previous answer follows edits made with Back until
// the form is saved. Other groups, explicit colors and Ungrouped stay independent.
function useGuidedGroup(groups: PlanGroup[], goals: Suggestion[], pending: boolean, auto: boolean) {
  const [selection, select] = useState<GroupChoice | { pending: true; color?: GroupColor }>()
  const fallback = auto ? defaultProjectGroup(groups, goals, pending) : ''
  let value: GroupChoice
  if (typeof selection === 'object' && 'pending' in selection) {
    const next = pending ? suggestedGroup(groups, goals[0]) : ''
    value = typeof next === 'string' || !selection.color ? next : { ...next, color: selection.color }
  } else if (typeof selection === 'string' && selection && !groups.some((g) => g.id === selection)) {
    value = ''
  } else value = selection ?? fallback
  function change(choice: GroupChoice) {
    if (
      pending &&
      typeof choice === 'object' &&
      !choice.custom &&
      choice.name === goals[0].name &&
      choice.parent === goals[0].parent
    ) {
      const source = suggestedGroup(groups, goals[0])
      select({
        pending: true,
        color: typeof source === 'object' && source.color !== choice.color ? choice.color : undefined,
      })
    } else select(choice)
  }
  return { groups, goals, value, change }
}

export function Guide({
  close,
  onComplete,
  onRestore,
  firstRun,
}: Close & {
  firstRun: boolean
  onRestore?: () => void
  onComplete: (plans: Plan[], day?: string) => void
}) {
  const { now, data, edit, clock } = usePlanner()
  const [welcome, showWelcome] = useState(firstRun)
  const [entries, setEntries] = useState(() => setupEntries(now))
  const [goal, setGoal] = useState('')
  const visionGroups = data.plans.find((p) => p.layer === 'vision' && p.managed)?.groups ?? []
  const projectGroups = data.plans.find((p) => p.layer === 'projects' && p.managed)?.groups ?? []
  const monthlyGroups = workingMonth(data, monthOf(entries.monthly.start))?.groups ?? []
  const [color, chooseColor] = useState<GroupColor>(() => nextGroupColor(visionGroups))
  const visionGroup = goal.trim() ? (namedGroup(visionGroups, goal)?.id ?? { name: goal.trim(), color }) : ''
  const objectives = useMemo(() => activitySuggestions(data.plans, 'vision'), [data.plans])
  const projects = useMemo(() => activitySuggestions(data.plans, 'projects'), [data.plans])
  const projectPicker = useGuidedGroup(
    projectGroups,
    withPendingActivity(objectives, entries.vision.name, visionGroups, visionGroup),
    !!entries.vision.name.trim(),
    true,
  )
  const monthlyPicker = useGuidedGroup(
    monthlyGroups,
    withPendingActivity(projects, entries.projects.name, projectGroups, projectPicker.value),
    !!entries.projects.name.trim(),
    false,
  )
  const grouping = {
    vision: undefined,
    projects: { ...projectPicker, label: 'Which objective does this support?' },
    monthly: {
      ...monthlyPicker,
      label: 'Which project does this support? (optional)',
      source: 'short-term projects' as const,
    },
    daily: undefined,
  }
  const [step, setStep] = useState<Page>('vision')
  const picker = grouping[step]
  const [discard, setDiscard] = useState(false)
  const [error, setError] = useState('')
  const heading = useRef<HTMLHeadingElement>(null)
  const index = pages.indexOf(step)
  const filled = pages.filter((page) => entries[page].name.trim() || (page === 'vision' && goal.trim()))
  const exit = () => (filled.length ? setDiscard(true) : close())
  useEffect(() => {
    heading.current?.focus()
  }, [welcome, step, discard])

  function go(to?: Page) {
    const finish = to === undefined
    if (finish || pages.indexOf(to) > index) {
      for (const page of filled) {
        if (page !== step && !finish) continue
        if (!entries[page].name.trim()) continue
        const group = grouping[page]
        const issue = dateError(page, entries[page]) ?? (group && groupChoiceError(group.groups, group.value))
        if (issue) {
          setStep(page)
          setError(issue)
          return
        }
      }
    }
    setError('')
    if (!finish) return setStep(to)
    const destinations: Plan[] = []
    let adding = step
    try {
      if (filled.length || data.welcome) {
        edit((w) => {
          w.welcome = false
          for (const page of filled) {
            adding = page
            const entry = entries[page]
            if (page === 'daily') addDayEntry(w, makeTask(entry.start, entry.name))
            else if (page === 'vision' && !entry.name.trim())
              destinations.push(addVisionGoal(w, visionGroup, now))
            else
              destinations.push(
                addGuidedEntry(
                  w,
                  page,
                  entry,
                  iso(clock),
                  page === 'vision' ? visionGroup : grouping[page].value,
                ),
              )
          }
        })
      }
    } catch (err) {
      // edit discards the entire transaction, including any earlier questions.
      setStep(adding)
      setError(message(err))
      return
    }
    onComplete(destinations, filled.includes('daily') ? entries.daily.start : undefined)
  }
  if (welcome)
    return (
      <Modal title="Are you ready to set your long-term goal?" eyebrow="Welcome" close={close}>
        <div className="guide-welcome">
          <Landscape />
          <p>
            Start with one goal. Four short questions turn it into a project, a monthly task and a first step
            for your day.
          </p>
        </div>
        <footer>
          <button type="button" className="link" onClick={close}>
            Not now
          </button>
          {onRestore && (
            <button type="button" className="link" onClick={onRestore}>
              Restore backup
            </button>
          )}
          <span className="grow" />
          <button type="button" className="primary" data-first onClick={() => showWelcome(false)}>
            Long-term Goal
            <ArrowRight />
          </button>
        </footer>
      </Modal>
    )
  if (discard)
    return (
      <Confirm
        title="Discard your entries?"
        detail="This closes setup without adding anything. Your existing workspace won’t change."
        action="Discard"
        close={() => setDiscard(false)}
        confirm={close}
      />
    )
  return (
    <Modal title="Guided setup" eyebrow={`Question ${index + 1} of ${pages.length}`} close={exit} wide>
      <form
        className="guide"
        noValidate
        onSubmit={(e) => {
          e.preventDefault()
          go(pages[index + 1])
        }}
      >
        <div className="guide-layout">
          <nav className="guide-nav" aria-label="Setup questions">
            {pages.map((page) => {
              const Icon = fields[page].icon
              return (
                <button
                  key={page}
                  type="button"
                  aria-current={step === page ? 'step' : undefined}
                  onClick={() => go(page)}
                >
                  <Icon />
                  <span>{titles[page]}</span>
                  {page !== step && filled.includes(page) && <Check />}
                </button>
              )
            })}
          </nav>
          <select
            className="guide-jump"
            aria-label="Jump to step"
            value={step}
            onChange={(e) => go(e.target.value as Page)}
          >
            {pages.map((page, i) => (
              <option key={page} value={page}>
                {i + 1}. {titles[page]}
              </option>
            ))}
          </select>
          <div className="guide-body">
            <h3 ref={heading} tabIndex={-1} data-first>
              {titles[step]}
            </h3>
            <EntryStep
              key={step}
              page={step}
              entry={entries[step]}
              goal={
                step === 'vision'
                  ? { name: goal, set: setGoal, groups: visionGroups, color, choose: chooseColor }
                  : undefined
              }
              update={(change) => {
                setError('')
                setEntries((all) => ({ ...all, [step]: { ...all[step], ...change } }))
              }}
            >
              {picker && (
                <GroupPicker
                  {...picker}
                  change={(value) => {
                    setError('')
                    picker.change(value)
                  }}
                />
              )}
            </EntryStep>
            <ErrorLine error={error} />
          </div>
        </div>
        <footer>
          {step !== 'daily' && filled.length > 0 && (
            <button type="button" className="link" onClick={() => go()}>
              Save so far
            </button>
          )}
          <span className="grow" />
          {index > 0 && (
            <button type="button" onClick={() => go(pages[index - 1])}>
              <ArrowLeft />
              Back
            </button>
          )}
          <button className="primary" type="submit">
            {step === 'daily' ? 'See my plan' : 'Next'}
            <ArrowRight />
          </button>
        </footer>
      </form>
    </Modal>
  )
}
