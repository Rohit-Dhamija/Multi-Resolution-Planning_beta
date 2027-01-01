import { useEffect, useRef, useState } from 'react'
import {
  ArrowRight,
  Bell,
  CalendarCheck2,
  Check,
  Download,
  FileUp,
  FolderLock,
  Pencil,
  Smartphone,
  Square,
  SquareCheck,
  Trash2,
  X,
} from 'lucide-react'
import { iso, longDate, monthOf, shortDate, validDay } from './calendar.ts'
import { layers, titles } from './horizons.ts'
import {
  actionable,
  decode,
  type Block,
  type DaySnapshot,
  type Page,
  type Review,
  type Workspace,
} from './workspace.ts'
import { loggedTasks, subtotal, sumHours } from './dayPlan.ts'
import { ensureMonth, workingMonth } from './guidedEntry.ts'
import {
  defaultReviewTime,
  isReviewDue,
  journalEntries,
  markReviewed,
  reminderBanner,
  reminderPlanFields,
  removeReminder,
  reviewTime,
  saveReminder,
  type ReminderFields,
} from './reviews.ts'
import { message, mobileDay } from './portable.ts'
import { ErrorLine, IconButton, LabeledDate, Modal, usePlanner, type Close } from './ui.tsx'
import './reviews.css'

function FrozenTasks({ items, historical = false }: { items: Block[]; historical?: boolean }) {
  return (
    <ul className="frozen-tasks">
      {items.map((item) => {
        const past = historical || !!item.moved
        const total = actionable(item) && !item.hours ? subtotal(item) : ''
        const Box = item.done ? SquareCheck : Square
        return (
          <li key={item.id}>
            {actionable(item) && (!past || item.done) && (
              <Box role="img" aria-label={item.done ? 'Completed' : 'Not completed'} />
            )}
            {item.kind === 'heading' ? <strong>{item.title}</strong> : item.title}
            {item.moved && <small> · Moved</small>}
            {item.parallel && <small> · Parallel</small>}
            {actionable(item) && item.hours && <small> · {item.hours} h</small>}
            {total && <small> · {total} h total</small>}
            {item.note && <p>{item.note}</p>}
            {!!item.steps.length && <FrozenTasks items={item.steps} historical={past} />}
          </li>
        )
      })}
    </ul>
  )
}

function journalFocus({ tasks, focus }: Pick<DaySnapshot, 'tasks' | 'focus'>) {
  const logged = loggedTasks(tasks).map((b) => b.hours)
  return sumHours([...logged, focus])
}

function FrozenDay({ entry }: { entry: DaySnapshot }) {
  const stamp = new Date(entry.stamp).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
  const total = journalFocus(entry)
  return (
    <div>
      <strong>
        Saved <time dateTime={entry.stamp}>{stamp}</time>
      </strong>
      {total && <small> · {total} h of deep work</small>}
      {entry.tasks.length ? <FrozenTasks items={entry.tasks} /> : <p>No tasks planned.</p>}
      {entry.focus && <p>Other deep work: {entry.focus} h</p>}
      {entry.note && (
        <>
          <h3>Daily Note</h3>
          <p className={`note-ink ${entry.noteColor ?? ''}`}>{entry.note}</p>
        </>
      )}
    </div>
  )
}

function DayVersions({ snapshots, searching }: { snapshots: DaySnapshot[]; searching: boolean }) {
  const [expanded, expand] = useState(false)
  return (
    <details className="day-snapshot" onToggle={(e) => expand(e.currentTarget.open)}>
      <summary>
        {snapshots.length} {searching && 'matching '}saved {snapshots.length === 1 ? 'version' : 'versions'}
        <small> · Read-only</small>
      </summary>
      {expanded && snapshots.map((entry) => <FrozenDay key={entry.id} entry={entry} />)}
    </details>
  )
}

export function Journal({ close }: Close) {
  const { data, navigate } = usePlanner()
  const [search, query] = useState('')
  const term = search.trim()
  const entries = journalEntries(data, term)
  return (
    <Modal title="Daily journal" close={close} wide>
      <p>
        Open a date to edit its day plan and Daily Note. Expand the saved versions below it to see earlier
        plans.
      </p>
      <input
        data-first
        aria-label="Search journal"
        type="search"
        placeholder="Search dates, tasks and notes…"
        value={search}
        onChange={(e) => query(e.target.value)}
      />
      <div className="journal-list">
        {!entries.length && <p>{term ? 'No matching dates.' : 'Your dated entries will appear here.'}</p>}
        {entries.map((entry) => {
          const { date, tasks, note, snapshots } = entry
          const total = journalFocus(entry)
          return (
            <div className="journal-day" key={date}>
              <button
                title="Open day plan"
                onClick={() => {
                  navigate('daily', date)
                  close()
                }}
              >
                <div>
                  <strong>{longDate(date)}</strong>
                  {!!tasks.length && <p>{tasks.map((t) => t.title).join(' · ')}</p>}
                  {note.trim() && (
                    <p>
                      Daily Note: <span className={`note-ink ${entry.noteColor ?? ''}`}>{note}</span>
                    </p>
                  )}
                </div>
                {total && <small>{total} h of deep work</small>}
                <ArrowRight />
              </button>
              {!!snapshots.length && <DayVersions snapshots={snapshots} searching={!!term} />}
            </div>
          )
        })}
      </div>
    </Modal>
  )
}

const repeats = {
  once: 'One time only',
  daily: 'Daily',
  twiceMonthly: 'Twice monthly',
  monthly: 'Monthly',
  quarterly: 'Quarterly',
  sixMonths: 'Every six months',
}
const occurrence = (r: Review) => `${r.id}:${r.date}:${reviewTime(r)}`

function useReviewActions(report: (text: string) => void) {
  const { data, edit, navigate, clock } = usePlanner()
  function visit(r: Review) {
    let selection = r.layer === 'daily' ? r.date : undefined
    if (r.layer === 'monthly') {
      const month = monthOf(r.date)
      selection = workingMonth(data, month)?.id
      if (!selection)
        edit((w) => {
          selection = ensureMonth(w, month, iso(clock)).id
        })
    }
    navigate(r.layer, selection)
  }
  function accept(r: Review) {
    let accepted = false
    edit((w) => {
      accepted = markReviewed(w, r.id, clock)
    })
    if (accepted)
      report(
        r.layer === 'daily'
          ? `${shortDate(r.date)} marked as planned. See the saved version in Help → Daily journal.`
          : `${titles[r.layer]} marked as planned. See the saved version in History.`,
      )
  }
  return { visit, accept }
}

export function ReviewAlerts({ open, paused }: { open: () => void; paused: boolean }) {
  const { data, clock, notify } = usePlanner()
  const { visit, accept } = useReviewActions(notify)
  const sent = useRef(new Set<string>())
  const [dismissed, dismiss] = useState(new Set<string>())
  const [arrival, announce] = useState<string>()
  const visible = data.reviews.filter((r) => isReviewDue(r, clock) && !dismissed.has(occurrence(r)))
  useEffect(() => {
    if (paused || !visible.length) {
      announce(undefined)
      return
    }
    // Batch simultaneous arrivals. A clock tick, edit or panel closing must not
    // replay an occurrence already shown during this session.
    const next = visible.find((r) => !sent.current.has(occurrence(r)))
    if (!next) return
    for (const r of visible) sent.current.add(occurrence(r))
    announce(occurrence(next))
    try {
      window.plannerDesktop?.remind?.(visible.length, visible.length === 1 ? next.layer : undefined)
    } catch {
      // OS notifications are optional. The in-app reminder stays available.
    }
  }, [visible, paused])
  useEffect(() => {
    if (!arrival) return
    let timer: number
    const start = () => {
      timer = window.setTimeout(() => announce(undefined), 3500)
    }
    // A minimized app can still send a native notification. Give the in-app
    // reminder its moment when the workspace is actually visible.
    if (document.hidden) document.addEventListener('visibilitychange', start, { once: true })
    else start()
    return () => {
      document.removeEventListener('visibilitychange', start)
      window.clearTimeout(timer)
    }
  }, [arrival])
  const banner = reminderBanner(visible)
  if (paused || !banner) return null
  const { prompt, single } = banner
  return (
    <section className={`review-alert no-print${arrival ? ' is-floating' : ''}`} aria-label="Plan reminders">
      <Bell />
      <div role="status" aria-atomic="true">
        <strong>{prompt}</strong>
      </div>
      <div className="actions">
        {single ? (
          <>
            <button
              onClick={() => {
                announce(undefined)
                visit(single)
              }}
            >
              Open plan
            </button>
            <button className="review-confirm" onClick={() => accept(single)}>
              Mark planned
            </button>
          </>
        ) : (
          <button className="review-confirm" aria-haspopup="dialog" onClick={open}>
            Open reminders
          </button>
        )}
      </div>
      <IconButton
        name={single ? 'Dismiss reminder' : 'Dismiss reminders'}
        onClick={() => dismiss(new Set([...dismissed, ...visible.map(occurrence)]))}
      >
        <X />
      </IconButton>
    </section>
  )
}

export function Reviews({ page, close }: { page: Page } & Close) {
  const { now, clock, data, edit } = usePlanner()
  const [notice, report] = useState('')
  const { visit, accept } = useReviewActions(report)
  const fresh: ReminderFields = { ...reminderPlanFields(page), date: now, time: defaultReviewTime, note: '' }
  const [fields, setFields] = useState(fresh)
  const { id, layer, date, time, note, cadence } = fields
  function change(values: Partial<ReminderFields>) {
    setFields({ ...fields, ...values })
    report('')
  }
  return (
    <Modal title="Plan reminders" close={close} wide>
      <p>
        Reminders use local time and catch up when you return. Mark planned saves a version of the scheduled
        day or month, even without edits. For {titles.vision} or {titles.projects}, it saves the tab’s applied
        charts, not drafts.
      </p>
      {!id && !!data.reviews.length && (
        <>
          <h3>Scheduled reminders</h3>
          <div className="reviews">
            {[...data.reviews]
              .sort((a, b) => a.date.localeCompare(b.date) || reviewTime(a).localeCompare(reviewTime(b)))
              .map((r) => {
                const due = isReviewDue(r, clock)
                const repeat = r.repetition?.cadence ?? 'once'
                const label = `${titles[r.layer]} · ${shortDate(r.date)} at ${reviewTime(r)}`
                return (
                  <div key={r.id} className={due ? 'due' : ''} role="group" aria-label={label}>
                    <button
                      className="review-link"
                      title="Open plan"
                      onClick={() => {
                        visit(r)
                        close()
                      }}
                    >
                      <Bell />
                      <div>
                        <strong>{label}</strong>
                        <small>
                          {[due && 'Due', repeats[repeat], repeat === 'twiceMonthly' && '1st & 15th', r.note]
                            .filter(Boolean)
                            .join(' · ')}
                        </small>
                      </div>
                    </button>
                    {due && (
                      <button className="link review-accept" onClick={() => accept(r)}>
                        <Check /> Mark planned
                      </button>
                    )}
                    <IconButton
                      name="Edit reminder"
                      onClick={() =>
                        change({
                          id: r.id,
                          layer: r.layer,
                          date: r.date,
                          time: reviewTime(r),
                          note: r.note,
                          cadence: repeat,
                        })
                      }
                    >
                      <Pencil />
                    </IconButton>
                    <IconButton
                      name={r.repetition ? 'Stop repeating' : 'Remove reminder'}
                      onClick={() => {
                        edit((w) => removeReminder(w, r.id))
                        report('Reminder removed.')
                      }}
                    >
                      <Trash2 />
                    </IconButton>
                  </div>
                )
              })}
          </div>
        </>
      )}
      {notice && (
        <p role="status" className="hint review-notice">
          {notice}
        </p>
      )}
      <form
        className="review-form"
        key={id}
        onSubmit={(e) => {
          e.preventDefault()
          if (!validDay(date) || !time) return
          edit((w) => saveReminder(w, fields))
          setFields(id ? fresh : { ...fresh, ...reminderPlanFields(layer) })
          report(id ? 'Reminder updated.' : 'Reminder added.')
        }}
      >
        <div className="spread">
          <h3>{id ? 'Edit reminder' : 'New reminder'}</h3>
          {!id && !!data.reviews.length && (
            <small>Use the pencil above to change an existing reminder.</small>
          )}
        </div>
        <div className="field-pair">
          <label>
            Plan
            <select
              autoFocus={!!id}
              value={layer}
              onChange={(e) => change(reminderPlanFields(e.target.value as Page, fields))}
            >
              {[...layers, 'daily' as const].map((p) => (
                <option key={p} value={p}>
                  {titles[p]}
                </option>
              ))}
            </select>
          </label>
          <label>
            Repeat
            <select
              value={cadence}
              onChange={(e) => change({ cadence: e.target.value as keyof typeof repeats })}
            >
              {Object.entries(repeats).map(([k, name]) => (
                <option key={k} value={k}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="field-pair review-when">
          <LabeledDate date={date} onChange={(date) => change({ date })} />
          <label>
            Time
            <input
              required
              type="time"
              value={time}
              onChange={(e) => change({ time: e.target.value.slice(0, 5) })}
            />
          </label>
          <label>
            Note (optional)
            <input
              value={note}
              onChange={(e) => change({ note: e.target.value })}
              placeholder="What do you want to plan?"
            />
          </label>
        </div>
        {cadence !== 'once' && (
          <p className="hint">
            {cadence === 'twiceMonthly'
              ? 'Starts on the chosen date, then repeats on the 1st and 15th. For other dates, use two monthly reminders.'
              : `Mark planned to advance to the next occurrence.${cadence === 'daily' ? '' : ' Shorter months use their last day.'}`}
          </p>
        )}
        <footer>
          {id ? (
            <button type="button" onClick={() => setFields(fresh)}>
              Cancel
            </button>
          ) : (
            <button type="button" onClick={close}>
              Done
            </button>
          )}
          <button type="submit" className="primary">
            <CalendarCheck2 />
            {id ? 'Save changes' : 'Add reminder'}
          </button>
        </footer>
      </form>
    </Modal>
  )
}
export function ExportDay({ close }: Close) {
  const { data, date, download } = usePlanner()
  return (
    <Modal title="Take your day with you" close={close}>
      <div className="feature-callout">
        <Smartphone />
        <div>
          <strong>{longDate(date)}</strong>
          <p>
            Save a read-only HTML file to open on a phone. Includes tasks, headings, task notes and steps for
            this date only.
          </p>
        </div>
      </div>
      <p>
        The matrix, journal notes, deep work log and other plans stay out. This file is not encrypted.
        Transfer it yourself and open it in a browser; the copy won’t update.
      </p>
      <footer>
        <button onClick={close}>Cancel</button>
        <button
          className="primary"
          onClick={() => {
            if (download(`Day-${date}.html`, mobileDay(data, date))) close()
          }}
        >
          <Download />
          Save day file
        </button>
      </footer>
    </Modal>
  )
}
export function Restore({
  replace,
  cancel,
}: {
  replace: (data: Workspace) => string | null
  cancel?: () => void
}) {
  const ref = useRef<HTMLInputElement>(null)
  const [pending, setPending] = useState<Workspace>()
  const [error, setError] = useState('')
  async function choose(file: File) {
    setError('')
    setPending(undefined)
    try {
      const text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
      setPending(decode(text))
    } catch (err) {
      setError(message(err))
    }
  }
  return (
    <>
      <input
        ref={ref}
        hidden
        type="file"
        accept=".json,application/json"
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (file) void choose(file)
        }}
      />
      {pending ? (
        <div className="restore">
          <h3>Replace this workspace?</h3>
          <p>
            The selected file has {pending.plans.length} plans,{' '}
            {pending.snapshots.length + pending.daySnapshots.length} saved versions and {pending.tasks.length}{' '}
            entries. Restoring replaces everything; it does not merge. Save a backup of the current workspace
            first.
          </p>
          {pending.version === 5 && (
            <p>This backup uses the custom color format. Version 1.0.0 won’t open the restored workspace.</p>
          )}
          <div className="actions">
            <button
              onClick={() => {
                setPending(undefined)
                cancel?.()
              }}
            >
              Cancel
            </button>
            <button className="danger" onClick={() => setError(replace(pending) ?? '')}>
              Replace workspace
            </button>
          </div>
        </div>
      ) : (
        <button onClick={() => ref.current?.click()}>
          <FileUp />
          Restore backup
        </button>
      )}
      <ErrorLine error={error} />
    </>
  )
}
export function Files({
  path,
  replace,
  close,
}: { path: string; replace: (data: Workspace) => string | null } & Close) {
  const { data, now, download } = usePlanner()
  return (
    <Modal eyebrow="Backups" title="Backup & restore" close={close}>
      <div className="feature-callout">
        <FolderLock />
        <div>
          <strong>{window.plannerDesktop ? 'Local desktop file' : 'Browser storage'}</strong>
          <p className="path">{path}</p>
        </div>
      </div>
      <p>
        {window.plannerDesktop
          ? 'The app saves your workspace and keeps a previous copy on this computer.'
          : 'Browser storage can be cleared or change if you move this file. Export a backup regularly. This profile is separate from the desktop app.'}{' '}
        Files are not encrypted. Anyone with access to the files can read them.
      </p>
      <p>
        The app does not sync your data. Your operating system or folder provider might. To switch computers,
        export a backup, transfer it yourself and restore it on the other device.
      </p>
      <div className="transfer">
        <button
          className="primary"
          onClick={() => download(`Planning-${now}.mrp.json`, JSON.stringify(data, null, 2))}
        >
          <Download />
          Export backup
        </button>
        <Restore replace={replace} />
      </div>
      <footer>
        <button onClick={close}>Done</button>
      </footer>
    </Modal>
  )
}
