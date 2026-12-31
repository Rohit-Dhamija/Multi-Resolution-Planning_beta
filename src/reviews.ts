import {
  iso,
  longDate,
  monthOf,
  nextReview,
  pad,
  planningDate,
  shiftDay,
  validDay,
  type ReviewCadence,
} from './calendar.ts'
import { ensureMonth } from './guidedEntry.ts'
import { layers } from './horizons.ts'
import {
  allBlocks,
  recordedDays,
  snapshotOf,
  uid,
  type DaySnapshot,
  type Page,
  type Review,
  type Workspace,
} from './workspace.ts'

export const defaultReviewTime = '15:00'
const usualCadence: Record<Page, ReviewCadence> = {
  vision: 'quarterly',
  projects: 'monthly',
  monthly: 'twiceMonthly',
  daily: 'daily',
}
const planningPrompts: Record<Page, string> = {
  vision: 'Plan the next quarter',
  projects: 'Plan next month',
  monthly: 'Plan the rest of the month',
  daily: 'Plan tomorrow',
}

// Only a single visible reminder can be opened or marked directly from the banner.
export function reminderBanner(visible: readonly Review[]) {
  if (!visible.length) return null
  const single = visible.length === 1 ? visible[0] : undefined
  return {
    prompt: single ? planningPrompts[single.layer] : `${visible.length} plan reminders`,
    single,
  }
}

// Older reminders were date-only: they became due as soon as the local day began.
export const reviewTime = (r: Review) => r.time ?? '00:00'
const localTime = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`

export function defaultReviews(now: string): Review[] {
  const anchor = planningDate(now)
  return [...layers, 'daily' as const].map((layer) => {
    const cadence = usualCadence[layer]
    return {
      id: uid(),
      layer,
      date: cadence === 'daily' ? anchor : nextReview(anchor, cadence, anchor),
      time: defaultReviewTime,
      note: '',
      repetition: { cadence, anchor },
    }
  })
}

export function isReviewDue(r: Review, clock: Date): boolean {
  const today = iso(clock)
  return today > r.date || (today === r.date && localTime(clock) >= reviewTime(r))
}

export type ReminderFields = Pick<Review, 'layer' | 'date' | 'note'> & {
  id?: string
  time: string
  cadence: ReviewCadence | 'once'
}

// Changing plans suggests a cadence only for a new reminder. An edit keeps the
// user's repeat choice, including a date-only reminder from an older workspace.
export function reminderPlanFields(layer: Page, draft?: ReminderFields) {
  return { layer, cadence: draft?.id ? draft.cadence : usualCadence[layer] }
}

export function saveReminder(w: Workspace, { id, cadence, ...fields }: ReminderFields) {
  const index = w.reviews.findIndex((r) => r.id === id)
  if (id && index < 0) return
  const old = w.reviews[index]
  const reminder: Review = { ...fields, id: id ?? uid(), note: fields.note.trim() }
  if (cadence !== 'once') {
    // Editing the time or note in a short month must not turn a 31st into a 28th.
    const prior = old?.date === fields.date ? old.repetition : undefined
    reminder.repetition = { cadence, anchor: prior?.cadence === cadence ? prior.anchor : fields.date }
  }
  if (old) w.reviews[index] = reminder
  else w.reviews.push(reminder)
}

export function removeReminder(w: Workspace, id: string) {
  w.reviews = w.reviews.filter((r) => r.id !== id)
}

function dayFields(w: Workspace, date: string) {
  const day = w.days[date]
  return {
    note: day?.note ?? '',
    ...(day?.noteColor ? { noteColor: day.noteColor } : {}),
    focus: day?.focus ?? '',
  }
}

// Check the live reminder and advance it in the same edit as the snapshot. Stale
// clicks cannot acknowledge a removed reminder or its future occurrence.
export function markReviewed(w: Workspace, id: string, clock: Date) {
  const r = w.reviews.find((item) => item.id === id)
  if (!r || !isReviewDue(r, clock)) return false
  const now = iso(clock)
  if (r.layer === 'daily') {
    w.daySnapshots.unshift({
      id: uid(),
      date: r.date,
      stamp: clock.toISOString(),
      tasks: structuredClone(w.tasks.filter((task) => task.place === r.date)),
      ...dayFields(w, r.date),
    })
  } else {
    const plans =
      r.layer === 'monthly'
        ? [ensureMonth(w, monthOf(r.date), now)]
        : w.plans.filter((p) => p.layer === r.layer)
    w.snapshots.unshift(...plans.map((p) => ({ ...snapshotOf(p, '', now, now), stamp: clock.toISOString() })))
  }
  if (r.repetition) {
    // Catch up once, without skipping a review still to come later today.
    const after = localTime(clock) < reviewTime(r) ? shiftDay(now, -1) : now
    const next = nextReview(r.repetition.anchor, r.repetition.cadence, after)
    if (validDay(next)) {
      r.date = next
      return true
    }
  }
  removeReminder(w, id)
  return true
}

type JournalDay = Pick<DaySnapshot, 'date' | 'tasks' | 'note' | 'noteColor' | 'focus'>

// A reviewed but empty day may have no working record. Group by scheduled date,
// keeping saved versions separate from the editable outline, notes and time.
export function journalEntries(w: Workspace, search = '') {
  const term = search.trim().toLowerCase()
  function matches({ date, note, tasks }: JournalDay) {
    if (!term) return true
    return [date, longDate(date), note, ...[...allBlocks(tasks)].flatMap((x) => [x.title, x.note])]
      .join(' ')
      .toLowerCase()
      .includes(term)
  }
  const dates = new Set([...recordedDays(w), ...w.daySnapshots.map((entry) => entry.date)])
  const rows = new Map<string, JournalDay & { snapshots: DaySnapshot[] }>()
  for (const date of dates) rows.set(date, { date, tasks: [], ...dayFields(w, date), snapshots: [] })
  for (const task of w.tasks) rows.get(task.place)?.tasks.push(task)
  for (const entry of w.daySnapshots) {
    if (matches(entry)) rows.get(entry.date)!.snapshots.push(entry)
  }
  return [...rows.values()]
    .filter((row) => row.snapshots.length || matches(row))
    .sort((a, b) => b.date.localeCompare(a.date))
}
