import { useEffect, useState } from 'react'
import {
  CalendarPlus,
  CheckCheck,
  ChevronRight,
  Focus,
  Grid2X2,
  ListChecks,
  NotebookPen,
  Triangle,
} from 'lucide-react'
import { longDate, shiftDay, shortDate, validDay } from './calendar.ts'
import { beginDay, dayFocus, freshDay, hasPendingWork, planNextDay } from './dayPlan.ts'
import { journalDay, matrixLabels, quadrants, type Quadrant } from './workspace.ts'
import { BlockEditor, BlockList, DropZone, HoursInput, type EditorState } from './Blocks.tsx'
import { RecentDays } from './FocusHistory.tsx'
import { NoteColor } from './NoteColor.tsx'
import { Modal, usePlanner, type Close } from './ui.tsx'

function FocusLog({ close }: Close) {
  const { date, data, edit } = usePlanner()
  const { logged, other, total } = dayFocus(data, date)
  return (
    <Modal title="Deep work hours" eyebrow={longDate(date)} close={close}>
      <p>
        Log time on tasks without subtasks. Parent totals include all their subtasks, counted once here.
        Parallel work doesn’t add hours.
      </p>
      <div className="time-breakdown">
        {logged.map((b) => (
          <div key={b.id}>
            <span>{b.title}</span>
            <strong>{b.hours} h</strong>
          </div>
        ))}
        <div>
          <span>
            Other deep work hours<small>Not already logged on a task</small>
          </span>
          <HoursInput
            name="Other deep work hours"
            value={other}
            change={(value) =>
              edit((w) => {
                if (value) beginDay(w, date)
                journalDay(w, date).focus = value
              })
            }
          />
        </div>
        <div className="focus-sum">
          <strong>Day total</strong>
          <strong>{total || '0'} h</strong>
        </div>
      </div>
      {Number(total) > 24 && (
        <p className="error-line">More than 24 hours logged. Check for overlapping entries.</p>
      )}
      <footer>
        <button className="primary" onClick={close}>
          Done
        </button>
      </footer>
    </Modal>
  )
}

export function carryLabel(date: string, now: string) {
  return date === now
    ? 'Plan tomorrow'
    : validDay(shiftDay(date, 1))
      ? `Plan ${shortDate(shiftDay(date, 1))}`
      : 'Plan next day'
}
export function useNextDay(announce?: (day: string) => void) {
  const { date, edit, navigate, notify } = usePlanner()
  return (source = date) => {
    const next = shiftDay(source, 1)
    if (!validDay(next)) return
    let count = 0
    // If Enter hasn't been pressed on an open quick-entry row, commit it before copying.
    for (const input of document.querySelectorAll<HTMLInputElement>('.plan-card .quick input')) {
      if (input.value.trim()) input.form?.requestSubmit()
    }
    edit((w) => {
      count = planNextDay(w, source).added
      w.welcome = false
    })
    navigate('daily', next)
    if (next !== date && announce) announce(next)
    else
      notify(
        count
          ? `Copied unfinished work to ${shortDate(next)}. ${shortDate(source)} is unchanged.`
          : `${shortDate(next)} is open. No additional tasks to copy.`,
      )
    requestAnimationFrame(() =>
      document
        .querySelector<HTMLInputElement>('.plan-card input[aria-label="Add a task"]')
        ?.focus({ preventScroll: true }),
    )
  }
}

export function useRollover() {
  const { date } = usePlanner()
  const [destination, setDestination] = useState('')
  const nextDay = useNextDay(setDestination)
  useEffect(() => {
    if (!destination) return
    if (date !== destination) {
      setDestination('')
      return
    }
    const hide = () => setDestination('')
    const timer = setTimeout(hide, 1600)
    window.addEventListener('pointerdown', hide)
    // Capture avoids dismissing the announcement with the same Ctrl/Cmd+D that opened it.
    window.addEventListener('keydown', hide, true)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('pointerdown', hide)
      window.removeEventListener('keydown', hide, true)
    }
  }, [date, destination])
  useEffect(() => {
    function shortcut(e: KeyboardEvent) {
      if (
        (e.metaKey || e.ctrlKey) &&
        e.key.toLowerCase() === 'd' &&
        !e.altKey &&
        !e.shiftKey &&
        !document.querySelector('dialog[open], .timer-docked')
      ) {
        e.preventDefault()
        if (!e.repeat) {
          if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
          nextDay()
        }
      }
    }
    document.addEventListener('keydown', shortcut)
    return () => document.removeEventListener('keydown', shortcut)
  })
  return {
    nextDay,
    transition: destination && date === destination && (
      <div key={destination} className="day-transition no-print" role="status" aria-atomic="true">
        <div>
          <span>Date changed to</span>
          <strong>{longDate(destination)}</strong>
        </div>
      </div>
    ),
  }
}

export function Daily() {
  const { data, date, edit } = usePlanner()
  const [editor, setEditor] = useState<EditorState | null>(null)
  const [focus, setFocus] = useState(false)
  const [closed, fold] = useState<Partial<Record<Quadrant | 'day' | 'matrix' | 'notes', boolean>>>({})
  const [showDone, toggleDone] = useState(false)
  const nextDay = useNextDay()
  const prev = shiftDay(date, -1)
  const items = data.tasks.filter((t) => t.place === date)
  const pendingYesterday = data.tasks.some(
    (t) => t.place === prev && (t.meal ? t.steps.some(hasPendingWork) : hasPendingWork(t)),
  )
  const done = data.tasks.filter((t) => !hasPendingWork(t) && quadrants.some((q) => q === t.place)).length
  const { total } = dayFocus(data, date)
  function disclosure(group: keyof typeof closed, title: string, icon?: React.ReactNode) {
    return (
      <button
        type="button"
        className="disclosure"
        aria-label={`${closed[group] ? 'Expand' : 'Collapse'} ${title}`}
        aria-expanded={!closed[group]}
        onClick={() => fold({ ...closed, [group]: !closed[group] })}
      >
        <Triangle />
        {icon}
        {title}
      </button>
    )
  }
  const empty = pendingYesterday ? (
    <div className="empty-day">
      <strong>Continue where you left off</strong>
      <button className="link" onClick={() => nextDay(prev)}>
        <CalendarPlus />
        Copy unfinished from {shortDate(prev)}
      </button>
    </div>
  ) : freshDay(data, date) ? (
    <p className="hint meal-hint">Use + to add a task, or drag one here from the matrix.</p>
  ) : (
    <div className="empty-day">
      <ListChecks />
      <strong>Start with one task</strong>
      <p>Type above, or drag a task here from the matrix.</p>
    </div>
  )
  return (
    <div className="daily-grid">
      <div className="daily-column">
        <DropZone place={date} className="card plan-card">
          <header className="section-title">
            <h2>{disclosure('day', 'Day plan')}</h2>
          </header>
          {!closed.day && (
            <div className="plan-body">
              <BlockList key={date} items={items} target={{ place: date }} open={setEditor} empty={empty} />
            </div>
          )}
          <button
            className="focus-log"
            type="button"
            onClick={() => setFocus(true)}
            title="View and log deep work hours"
          >
            <Focus />
            <strong>Deep work hours</strong>
            <span className="grow" />
            <span aria-live="polite" className="hours-total">
              {total || '0'} <span>h</span>
            </span>
            <ChevronRight />
          </button>
          {Number(total) > 24 && (
            <p className="error-line">Check the task entries. This day exceeds 24 hours.</p>
          )}
        </DropZone>
        <section className="card reflection">
          <header className="spread">
            <h2>{disclosure('notes', 'Daily Note', <NotebookPen />)}</h2>
            <NoteColor date={date} />
          </header>
          {!closed.notes && (
            <textarea
              className={`note-ink ${data.days[date]?.noteColor ?? ''}`}
              aria-label="Daily Note"
              value={data.days[date]?.note ?? ''}
              rows={1}
              placeholder="Summarize your day in one or two words"
              onChange={(e) => {
                const text = e.target.value
                edit((w) => {
                  if (text.trim()) beginDay(w, date)
                  journalDay(w, date).note = text
                })
              }}
            />
          )}
        </section>
        <RecentDays />
      </div>
      <section className="card matrix">
        <header className="section-title">
          <h2>{disclosure('matrix', 'Eisenhower matrix', <Grid2X2 />)}</h2>
          <small>Shared across days</small>
        </header>
        {!closed.matrix && (
          <>
            <div className="quadrants">
              {quadrants.map((q) => {
                const tasks = data.tasks.filter((t) => t.place === q && (showDone || hasPendingWork(t)))
                return (
                  <DropZone key={q} className={`quadrant ${q}`} place={q}>
                    <h3>{disclosure(q, matrixLabels[q])}</h3>
                    {!closed[q] && <BlockList items={tasks} target={{ place: q }} open={setEditor} />}
                  </DropZone>
                )
              })}
            </div>
            <div className="matrix-help no-print">
              <p className="hint">Drag a task into the day plan. Expand a row to add subtasks.</p>
              {!!done && (
                <button className="link" aria-pressed={showDone} onClick={() => toggleDone(!showDone)}>
                  <CheckCheck />
                  {showDone ? 'Hide completed' : `Completed (${done})`}
                </button>
              )}
            </div>
          </>
        )}
      </section>
      {editor && <BlockEditor state={editor} showCompletedMatrix={showDone} close={() => setEditor(null)} />}
      {focus && <FocusLog close={() => setFocus(false)} />}
    </div>
  )
}
