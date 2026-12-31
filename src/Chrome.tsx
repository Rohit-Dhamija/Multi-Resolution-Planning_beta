import { useState } from 'react'
import {
  Bell,
  ChartNoAxesCombined,
  CalendarPlus,
  CalendarRange,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  Compass,
  Layers,
  ListTodo,
  Moon,
  HardDriveDownload,
  Smartphone,
  Sun,
} from 'lucide-react'
import {
  calendarDays,
  dateLabel,
  dayOf,
  iso,
  longDate,
  monthLabel,
  monthOf,
  shiftDay,
  shiftMonth,
  validDay,
} from './calendar.ts'
import { layers, titles } from './horizons.ts'
import { isReviewDue } from './reviews.ts'
import { recordedDays, type Page } from './workspace.ts'
import { IconButton, Modal, usePlanner, type Close } from './ui.tsx'
import { carryLabel, useRollover } from './Daily.tsx'
import { Logo } from './Scenery.tsx'

const icons = { vision: Compass, projects: Layers, monthly: CalendarRange, daily: ListTodo }
export type Panel = 'guide' | 'help' | 'journal' | 'focus' | 'phone' | 'reviews' | 'files'
export type Status = 'Local workspace' | 'Saved locally' | 'Saving…' | 'Not saved'
type Open = { open: (panel: Panel) => void }

export function TopBar({ page, status, open }: Open & { page: Page; status: Status }) {
  const { data, clock, navigate, edit } = usePlanner()
  const due = data.reviews.filter((r) => isReviewDue(r, clock)).length
  const nextTheme = data.theme === 'dark' ? 'light' : 'dark'
  const themeLabel = `Switch to ${nextTheme} mode`
  return (
    <header className="topbar">
      <div className="brand">
        <Logo />
        <span>
          Multi-Resolution
          <br />
          Planning
        </span>
      </div>
      <nav className="tabs" aria-label="Planning workspaces">
        {[...layers, 'daily' as const].map((key) => {
          const Icon = icons[key]
          return (
            <button
              key={key}
              data-page={key}
              aria-current={page === key ? 'page' : undefined}
              onClick={() => navigate(key)}
            >
              <Icon />
              <span>{titles[key]}</span>
            </button>
          )
        })}
      </nav>
      <div className="utility">
        <button className={due ? 'review-due' : ''} onClick={() => open('reviews')} title="Plan reminders">
          <Bell />
          <span>Plan reminders</span>
          {due > 0 && <b>{due} due</b>}
        </button>
        <button onClick={() => open('help')} title="Help and guided tour">
          <CircleHelp />
          <span>Help</span>
        </button>
        <button
          className="theme-switch"
          title={themeLabel}
          aria-label={themeLabel}
          onClick={() =>
            edit((w) => {
              w.theme = nextTheme
            })
          }
        >
          {nextTheme === 'dark' ? <Moon /> : <Sun />}
          <span>{nextTheme === 'dark' ? 'Dark mode' : 'Light mode'}</span>
        </button>
        <button className="local" onClick={() => open('files')} title="Backup & restore">
          <HardDriveDownload />
          <span>
            Backups<small className={status === 'Not saved' ? 'warn' : ''}>{status}</small>
          </span>
        </button>
      </div>
    </header>
  )
}
function Calendar({ close }: Close) {
  const { data, navigate, date, clock } = usePlanner()
  const today = iso(clock)
  const [month, setMonth] = useState(monthOf(date))
  const marked = new Set(recordedDays(data))
  function choose(key: string) {
    if (validDay(key)) {
      navigate('daily', key)
      close()
    }
  }
  return (
    <Modal title="Choose a day" close={close}>
      <section className="calendar">
        <div className="cal-head">
          <IconButton
            name="Previous month"
            disabled={month === '0001-01'}
            onClick={() => setMonth(shiftMonth(month, -1))}
          >
            <ChevronLeft />
          </IconButton>
          <h3 aria-live="polite">{monthLabel(month)}</h3>
          <IconButton
            name="Next month"
            disabled={month === '9999-12'}
            onClick={() => setMonth(shiftMonth(month, 1))}
          >
            <ChevronRight />
          </IconButton>
        </div>
        <div className="cal-days">
          {['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map((d) => (
            <small key={d}>{d}</small>
          ))}
          {calendarDays(month).map((k) =>
            monthOf(k) !== month || !validDay(k) ? (
              <span key={k} />
            ) : (
              <button
                key={k}
                aria-label={longDate(k)}
                aria-current={today === k ? 'date' : undefined}
                aria-pressed={date === k}
                className={marked.has(k) ? 'has-record' : ''}
                onClick={() => choose(k)}
              >
                {Number(k.slice(8))}
              </button>
            ),
          )}
        </div>
        {/* Native date fields can emit a valid year like 0002 midway through typing 2027. */}
        <form
          className="cal-jump"
          onSubmit={(e) => {
            e.preventDefault()
            choose(String(new FormData(e.currentTarget).get('date')))
          }}
        >
          <input
            aria-label="Choose a date"
            type="date"
            name="date"
            required
            min="0001-01-01"
            max="9999-12-31"
            defaultValue={date}
          />
          <button type="submit" className="primary">
            Go
          </button>
          <button type="button" onClick={() => choose(today)}>
            Today
          </button>
        </form>
      </section>
    </Modal>
  )
}
export function DayHeading({ open }: Open) {
  const { now, clock, date, navigate } = usePlanner()
  const [calendar, show] = useState(false)
  const { nextDay: copy, transition } = useRollover()
  // The planner's opening date can be floored; Today always means the local calendar day.
  const today = iso(clock)
  const selected = date === today ? 'Today' : date === shiftDay(today, 1) ? 'Tomorrow' : 'Day plan'
  const shortLabel = dayOf(date).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: date.slice(0, 4) === now.slice(0, 4) ? undefined : 'numeric',
  })
  const previous = shiftDay(date, -1)
  const next = shiftDay(date, 1)
  const copyLabel = carryLabel(date, today)
  return (
    <>
      <div className="spread page-heading day-heading">
        <div className="day-date">
          <button
            className="date-tile"
            onClick={() => show(true)}
            title="Open calendar"
            aria-haspopup="dialog"
          >
            <span>{dateLabel(date, { month: 'short' })}</span>
            <strong>{Number(date.slice(-2))}</strong>
          </button>
          <div aria-live="polite" aria-atomic="true">
            <div className="eyebrow">
              {selected} · {date.slice(0, 4)}
            </div>
            <h1>{dateLabel(date, { weekday: 'long', month: 'long', day: 'numeric' })}</h1>
          </div>
        </div>
        <div className="actions date-controls no-print">
          <div className="date-browse" role="group" aria-label="Day navigation">
            <div className="day-stepper">
              <IconButton
                name="Previous day"
                disabled={!validDay(previous)}
                onClick={() => navigate('daily', previous)}
              >
                <ChevronLeft />
              </IconButton>
              <button onClick={() => show(true)} title="Choose a day" aria-haspopup="dialog">
                <time dateTime={date}>{shortLabel}</time>
              </button>
              <IconButton name="Next day" disabled={!validDay(next)} onClick={() => navigate('daily', next)}>
                <ChevronRight />
              </IconButton>
            </div>
            <button
              className="today-jump"
              title={`Go to today · ${longDate(today)}`}
              onClick={() => navigate('daily', today)}
            >
              Today
            </button>
          </div>
          <button onClick={() => open('phone')} title="Export day">
            <Smartphone />
            <span>Export day</span>
          </button>
          <button className="focus-history-link" onClick={() => open('focus')} title="Deep work history">
            <ChartNoAxesCombined />
            <span>Deep work history</span>
          </button>
          <button
            className="primary carry"
            onClick={() => copy()}
            disabled={!validDay(next)}
            aria-label={copyLabel}
            aria-keyshortcuts="Control+D Meta+D"
            title={`Copy the plan and unfinished work to the following day · ${navigator.platform.startsWith('Mac') ? '⌘' : 'Ctrl+'}D`}
          >
            <CalendarPlus />
            {copyLabel}
            <kbd aria-hidden="true" data-label={navigator.platform.startsWith('Mac') ? '⌘D' : 'Ctrl+D'} />
          </button>
        </div>
      </div>
      {transition}
      {calendar && <Calendar close={() => show(false)} />}
    </>
  )
}
