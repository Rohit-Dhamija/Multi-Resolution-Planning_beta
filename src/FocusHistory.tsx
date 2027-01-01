import { useId, useMemo, useState, type KeyboardEvent } from 'react'
import { ArrowRight, ChartNoAxesCombined, ChevronLeft, ChevronRight, Triangle } from 'lucide-react'
import { dateLabel, longDate, monthLabel, pad, shortDate } from './calendar.ts'
import { focusPlot, historyMonths, recentWeeks, type FocusEntry } from './focusHistory.ts'
import { IconButton, Modal, usePlanner, type Close } from './ui.tsx'
import './focusHistory.css'

const monthDay = (date: string) => dateLabel(date, { month: 'short', day: 'numeric' })
const dayLabel = (date: string) => dateLabel(date, { weekday: 'short', month: 'short', day: 'numeric' })

function DayNote({ date }: { date: string }) {
  const { data } = usePlanner()
  const item = data.days[date]
  return <span className={`note-ink ${item?.noteColor ?? ''}`}>{item?.note.trim() || '—'}</span>
}

export function RecentDays({ openHistory }: { openHistory: () => void }) {
  const { date, navigate } = usePlanner()
  const [open, setOpen] = useState(false)
  const weeks = useMemo(() => recentWeeks(date), [date])
  return (
    <section className="card recent-days">
      <header className="spread">
        <h2>
          <button className="disclosure" aria-expanded={open} onClick={() => setOpen(!open)}>
            <Triangle aria-hidden="true" /> Last 30 days
          </button>
        </h2>
        <button className="focus-history-link no-print" onClick={openHistory} title="Deep work history">
          <ChartNoAxesCombined />
          Deep work history
        </button>
      </header>
      {open && (
        <div className="recent-scroll" key={date}>
          <table aria-label={`Last 30 days through ${longDate(date)}`}>
            <thead>
              <tr>
                <th scope="col">Date</th>
                <th scope="col">Daily Note</th>
                <th scope="col" aria-label="Open day" />
              </tr>
            </thead>
            {[...weeks].map(([monday, days]) => (
              <tbody key={monday}>
                <tr className="recent-week">
                  <th scope="rowgroup" colSpan={3}>
                    <h3>
                      Week{' '}
                      <time dateTime={monday}>
                        {monday.slice(0, 4) === date.slice(0, 4) ? monthDay(monday) : shortDate(monday)}
                      </time>
                    </h3>
                  </th>
                </tr>
                {days.map((day) => (
                  <tr className="recent-day" key={day} data-date={day}>
                    <th scope="row">
                      <time dateTime={day}>{dayLabel(day)}</time>
                    </th>
                    <td>
                      <DayNote date={day} />
                    </td>
                    <td>
                      <button
                        className="link"
                        aria-label={`Jump to ${longDate(day)}`}
                        onClick={() => navigate('daily', day)}
                      >
                        Jump
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
        </div>
      )}
    </section>
  )
}

function FocusPlot({ month, entries, close }: Close & { month: string; entries: FocusEntry[] }) {
  const { navigate } = usePlanner()
  const { points, ticks, last, x } = useMemo(() => focusPlot(month, entries), [month, entries])
  const [cursor, select] = useState(points.length - 1)
  const [hover, preview] = useState<number>()
  const instructions = useId()
  const selected = points[cursor] ?? points.at(-1)
  if (!selected)
    return (
      <p className="focus-plot-empty">
        No hours recorded in {monthLabel(month)}. Enter hours beside a task or under Deep work hours in the
        Day plan. You can still read this month’s notes in View data.
      </p>
    )

  // Hover previews a value without changing the date on the way to Open day.
  const active = points[hover ?? cursor] ?? selected
  function move(e: KeyboardEvent<HTMLButtonElement>, index: number) {
    const end = points.length - 1
    const next: Record<string, number> = {
      ArrowLeft: Math.max(0, index - 1),
      ArrowRight: Math.min(end, index + 1),
      Home: 0,
      End: end,
    }
    if (!Object.hasOwn(next, e.key)) return
    e.preventDefault()
    e.currentTarget.parentElement!.querySelectorAll('button')[next[e.key]].focus()
  }

  return (
    <figure className="focus-figure">
      <div className="focus-plot-heading">
        <h3>Deep work hours</h3>
        <output className="focus-readout" aria-live="polite" aria-atomic="true">
          <time dateTime={active.date}>{dayLabel(active.date)}</time>
          <strong>{active.total} h</strong>
        </output>
      </div>
      <div
        className="focus-plot"
        role="group"
        aria-label={`Deep work hours in ${monthLabel(month)}`}
        aria-describedby={instructions}
      >
        {ticks.map(({ y, label }) => (
          <div key={label} aria-hidden="true" className="focus-y" style={{ top: y }}>
            <span>{label} h</span>
          </div>
        ))}
        {[1, 8, 15, 22, last].map((day) => (
          <span key={day} aria-hidden="true" className="focus-x" style={{ left: x(day) }}>
            {monthDay(`${month}-${pad(day)}`)}
          </span>
        ))}
        <svg className="focus-series" aria-hidden="true">
          {points.map(
            ({ date, x, y, connected }, i) =>
              connected && <line key={date} x1={points[i - 1].x} y1={points[i - 1].y} x2={x} y2={y} />,
          )}
        </svg>
        {points.map(({ date, total, x, y }, i) => (
          <button
            key={date}
            className="focus-point"
            data-date={date}
            data-active={date === active.date || undefined}
            aria-pressed={date === selected.date}
            aria-label={`${longDate(date)}: ${total} h`}
            style={{ left: x, width: `${100 / (last - 1)}%` }}
            tabIndex={date === selected.date ? 0 : -1}
            onMouseEnter={() => preview(i)}
            onMouseLeave={() => preview(undefined)}
            onFocus={() => {
              preview(undefined)
              select(i)
            }}
            onKeyDown={(e) => move(e, i)}
            onClick={() => select(i)}
          >
            <span style={{ top: y }} />
          </button>
        ))}
      </div>
      <figcaption>
        <p id={instructions}>
          Gaps mean no hours were recorded. A dot at zero means you entered 0.
          <br />
          Select a point or use the left and right arrow keys to explore.
        </p>
        <button
          className="link"
          title={`Open ${longDate(selected.date)}`}
          onClick={() => {
            navigate('daily', selected.date)
            close()
          }}
        >
          Open day <ArrowRight aria-hidden="true" />
        </button>
      </figcaption>
    </figure>
  )
}

export function FocusHistory({ close }: Close) {
  const { data } = usePlanner()
  const months = useMemo(() => historyMonths(data), [data])
  const keys = [...months.keys()]
  const [choice, choose] = useState(() =>
    keys.find((key) => months.get(key)!.some((day) => day.total !== '')),
  )
  const month = choice && months.has(choice) ? choice : keys[0]
  const index = keys.indexOf(month)
  if (!month)
    return (
      <Modal title="Deep work history" close={close}>
        <h3>No hours recorded yet</h3>
        <p>
          Enter hours beside a task or under Deep work hours in the Day plan. Your daily totals will appear
          here.
        </p>
      </Modal>
    )
  const entries = months.get(month)!
  return (
    <Modal title="Deep work history" close={close} wide>
      <div className="focus-range">
        <IconButton
          name="Previous month"
          disabled={index === keys.length - 1}
          onClick={() => choose(keys[index + 1])}
        >
          <ChevronLeft />
        </IconButton>
        <select data-first aria-label="History month" value={month} onChange={(e) => choose(e.target.value)}>
          {keys.map((key) => (
            <option key={key} value={key}>
              {monthLabel(key)}
            </option>
          ))}
        </select>
        <IconButton name="Next month" disabled={index === 0} onClick={() => choose(keys[index - 1])}>
          <ChevronRight />
        </IconButton>
      </div>
      <div className="focus-history">
        <FocusPlot key={month} month={month} entries={entries} close={close} />
        <details className="focus-data">
          <summary>View data</summary>
          <table aria-label={`Daily deep work hours for ${monthLabel(month)}`}>
            <thead>
              <tr>
                <th scope="col">Date</th>
                <th scope="col">Hours</th>
                <th scope="col">Daily Note</th>
              </tr>
            </thead>
            <tbody>
              {entries.map(({ date, total }) => (
                <tr key={date} data-date={date}>
                  <th scope="row">
                    <time dateTime={date}>{dayLabel(date)}</time>
                  </th>
                  <td aria-label={total === '' ? 'No hours recorded' : undefined}>{total || '—'}</td>
                  <td>
                    <DayNote date={date} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      </div>
    </Modal>
  )
}
