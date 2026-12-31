import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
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
  byMonth,
  dateError,
  defaultThrough,
  setupEntries,
  type Entry,
} from './guidedEntry.ts'
import { GroupPicker } from './GroupPicker.tsx'
import {
  defaultProjectGroup,
  groupChoiceError,
  visionNames,
  withPendingGoal,
  type GroupChoice,
} from './groups.ts'
import { layers, titles } from './horizons.ts'
import { message } from './portable.ts'
import { Landscape } from './Scenery.tsx'
import { Confirm, ErrorLine, Modal, usePlanner, type Close } from './ui.tsx'
import { makeTask, type Page, type Plan } from './workspace.ts'
import './guide.css'

const pages = [...layers, 'daily'] as const
const fields = {
  vision: {
    icon: Compass,
    prompt: 'Think three years ahead. What would you like to be different in your life?',
    label: 'Your long-term goal',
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
  children,
}: {
  page: Page
  entry: Entry
  update: (change: Partial<Entry>) => void
  children?: ReactNode
}) {
  const field = fields[page]
  const { name, start, end } = entry
  const custom = !!name.trim() && !examples.some(([key]) => field[key] === name)
  const type = byMonth(page) ? 'month' : 'date'
  const max = byMonth(page) ? '9999-12' : '9999-12-31'
  return (
    <>
      <p>{field.prompt}</p>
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
              onClick={() => update({ name: selected ? '' : field[key] })}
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

export function Guide({
  close,
  onComplete,
  firstRun,
}: Close & {
  firstRun: boolean
  onComplete: (plans: Plan[], day?: string) => void
}) {
  const { now, data, edit, clock } = usePlanner()
  const [welcome, showWelcome] = useState(firstRun)
  const [entries, setEntries] = useState(() => setupEntries(now))
  const [visionGroup, chooseVisionGroup] = useState<GroupChoice>('')
  const [choice, chooseGroup] = useState<GroupChoice>()
  const visionGroups = data.plans.find((p) => p.layer === 'vision' && p.managed)?.groups ?? []
  const groups = data.plans.find((p) => p.layer === 'projects' && p.managed)?.groups ?? []
  const goal = entries.vision.name
  const savedGoals = useMemo(() => visionNames(data), [data.plans])
  const goals = withPendingGoal(savedGoals, goal)
  const grouping = {
    vision: { groups: visionGroups, value: visionGroup, change: chooseVisionGroup },
    projects: {
      groups,
      goals,
      value: choice ?? defaultProjectGroup(groups, goals, goal),
      change: chooseGroup,
    },
    monthly: undefined,
    daily: undefined,
  }
  const [step, setStep] = useState<Page>('vision')
  const picker = grouping[step]
  const [discard, setDiscard] = useState(false)
  const [error, setError] = useState('')
  const heading = useRef<HTMLHeadingElement>(null)
  const index = pages.indexOf(step)
  const filled = pages.filter((page) => entries[page].name.trim())
  const exit = () => (filled.length ? setDiscard(true) : close())
  useEffect(() => {
    heading.current?.focus()
  }, [welcome, step, discard])

  function go(to?: Page) {
    const finish = to === undefined
    if (finish || pages.indexOf(to) > index) {
      for (const page of filled) {
        if (page !== step && !finish) continue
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
            else destinations.push(addGuidedEntry(w, page, entry, iso(clock), grouping[page]?.value))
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
              update={(change) => {
                setError('')
                if (
                  step === 'vision' &&
                  change.name !== undefined &&
                  typeof choice === 'object' &&
                  !choice.custom &&
                  choice.name === goal.trim()
                )
                  chooseGroup(undefined)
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
