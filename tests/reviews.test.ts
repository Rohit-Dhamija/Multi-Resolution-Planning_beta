import assert from 'node:assert/strict'
import test from 'node:test'
import { nextReview } from '../src/calendar.ts'
import { dayFocus } from '../src/dayPlan.ts'
import { workingMonth } from '../src/guidedEntry.ts'
import {
  defaultReviews,
  defaultReviewTime,
  isReviewDue,
  journalEntries,
  markReviewed,
  reminderBanner,
  reminderPlanFields,
  removeReminder,
  saveReminder,
  type ReminderFields,
} from '../src/reviews.ts'
import { parseTex } from '../src/tex.ts'
import {
  blank,
  decode,
  journalDay,
  makeBlock,
  makePlan,
  makeTask,
  preserveParentEntry,
  type Review,
} from '../src/workspace.ts'

// No UTC suffix: the alarm follows the wall clock wherever the workspace opens.
const at = (date: string, time: string) => new Date(`${date}T${time}`)
const day = '2027-01-01'

test('fresh schedules start at the planning floor but the real local clock controls due status', () => {
  const w = blank('2026-12-29')
  assert.deepEqual(
    w.reviews.map((r) => [r.layer, r.repetition?.cadence, r.date, r.time]),
    [
      ['vision', 'quarterly', '2027-04-01', '15:00'],
      ['projects', 'monthly', '2027-02-01', '15:00'],
      ['monthly', 'twiceMonthly', '2027-01-15', '15:00'],
      ['daily', 'daily', day, '15:00'],
    ],
  )
  assert.equal(new Set(w.reviews.map((r) => r.id)).size, 4)
  const daily = w.reviews.find((r) => r.layer === 'daily')!
  assert.equal(isReviewDue(daily, at('2026-12-31', '23:59')), false)
  assert.equal(isReviewDue(daily, at(day, '14:59:59')), false)
  assert.equal(isReviewDue(daily, at(day, '15:00')), true)
  assert.equal(isReviewDue(daily, at('2027-01-02', '00:00')), true)
  assert.deepEqual(decode(JSON.stringify(w)), w)
})

test('single banners show only the planning prompt, regardless of schedule or note', () => {
  const expected = {
    daily: 'Plan tomorrow',
    monthly: 'Plan the rest of the month',
    projects: 'Plan next month',
    vision: 'Plan the next quarter',
  }
  for (const r of defaultReviews(day)) {
    const once = { id: r.id, layer: r.layer, date: day, note: 'Only in the dialog' }
    for (const reminder of [r, once]) {
      const banner = reminderBanner([reminder])
      assert.equal(banner?.prompt, expected[r.layer])
      assert.equal(banner?.single, reminder)
    }
  }
})

test('multiple visible reminders never target a single plan, even within one horizon', () => {
  const w = blank(day)
  const daily = w.reviews.find((r) => r.layer === 'daily')!
  const second = { ...daily, id: 'another', note: 'Only in the dialog' }
  assert.equal(reminderBanner([]), null)
  for (const visible of [w.reviews, [daily, second]]) {
    const banner = reminderBanner(visible)
    assert.equal(banner?.prompt, `${visible.length} plan reminders`)
    assert.equal(banner?.single, undefined)
  }
})

test('marking Plan tomorrow saves the scheduled day without copying unfinished work', () => {
  const w = blank(day)
  const tomorrow = '2027-01-02'
  w.tasks.push(makeTask(day, 'Unfinished'), makeTask(tomorrow, 'Already planned'))
  const before = structuredClone(w.tasks)
  const clock = at(day, '15:00')
  const banner = reminderBanner(w.reviews.filter((r) => isReviewDue(r, clock)))
  assert.ok(banner?.single)
  assert.equal(markReviewed(w, banner.single.id, clock), true)
  assert.equal(w.daySnapshots[0].date, day)
  assert.deepEqual(w.daySnapshots[0].tasks, [before[0]])
  assert.deepEqual(w.tasks, before)
  assert.equal(banner.single.date, tomorrow)
})

test('new reminders follow the selected plan; edits keep the authored repeat choice', () => {
  const defaults = defaultReviews(day)
  const draft: ReminderFields = {
    ...reminderPlanFields('vision'),
    date: day,
    time: defaultReviewTime,
    note: '',
  }
  assert.equal(draft.cadence, 'quarterly')
  assert.equal(draft.time, '15:00')
  for (const { layer, repetition } of defaults) {
    assert.deepEqual(reminderPlanFields(layer, { ...draft, cadence: 'once' }), {
      layer,
      cadence: repetition!.cadence,
    })
  }
  for (const cadence of ['sixMonths', 'once'] as const) {
    const edit = { ...draft, id: 'existing', cadence }
    assert.deepEqual(reminderPlanFields('projects', edit), { layer: 'projects', cadence })
    assert.deepEqual(reminderPlanFields('vision', edit), { layer: 'vision', cadence })
  }
})

test('six-month and one-time choices coexist with the quarterly vision schedule', () => {
  const w = blank(day)
  const original = structuredClone(w.reviews)
  const fields = { ...reminderPlanFields('vision'), date: day, time: '09:00', note: 'Custom' }
  saveReminder(w, { ...fields, cadence: 'sixMonths' })
  saveReminder(w, { ...fields, cadence: 'once' })
  const restored = decode(JSON.stringify(w))
  const [recurring, single] = restored.reviews.slice(original.length)
  assert.equal(markReviewed(restored, recurring.id, at(day, '09:00')), true)
  assert.equal(markReviewed(restored, single.id, at(day, '09:00')), true)
  assert.deepEqual(restored.reviews.slice(0, original.length), original)
  assert.equal(restored.reviews.length, original.length + 1)
  assert.equal(recurring.date, '2027-07-01')
  assert.equal(recurring.repetition?.cadence, 'sixMonths')
  assert.equal(restored.snapshots.length, 2)
  assert.deepEqual(journalEntries(restored), [])
})

test('quarters and months keep the creation day; twice a month is not a 14-day interval', () => {
  assert.deepEqual(
    defaultReviews('2027-01-31').map((r) => r.date),
    ['2027-04-30', '2027-02-28', '2027-02-01', '2027-01-31'],
  )
  assert.equal(nextReview('2027-01-31', 'quarterly', '2027-04-30'), '2027-07-31')
  assert.equal(nextReview('2027-11-30', 'quarterly', '2028-01-22'), '2028-02-29')
  assert.equal(nextReview(day, 'twiceMonthly', '2027-12-14'), '2027-12-15')
  assert.equal(nextReview(day, 'twiceMonthly', '2027-12-15'), '2028-01-01')
  assert.equal(nextReview(day, 'twiceMonthly', '2028-02-29'), '2028-03-01')
  assert.equal(nextReview('9999-11-30', 'monthly', '9999-11-30'), '9999-12-30')
})

test('a custom reminder on the final calendar date finishes without corrupting the workspace', () => {
  const w = blank(day)
  const defaults = structuredClone(w.reviews)
  const date = '9999-12-31'
  saveReminder(w, { layer: 'daily', date, time: '00:00', cadence: 'daily', note: 'Last day' })
  const custom = w.reviews.at(-1)!
  assert.equal(w.daySnapshots.length, 0)
  assert.equal(markReviewed(w, custom.id, at(date, '00:00')), true)
  assert.equal(w.daySnapshots[0].date, date)
  assert.deepEqual(w.reviews, defaults)
  assert.deepEqual(decode(JSON.stringify(w)), w)
})

test('custom v2 reminders retain their chosen dates and midnight semantics, without new defaults', () => {
  const { plans, tasks, days, welcome, snapshots } = blank(day)
  const old: Review = { id: 'legacy', layer: 'daily', note: 'Revisit', date: '2026-12-28' }
  const w = decode(JSON.stringify({ version: 2, plans, tasks, days, welcome, snapshots, reviews: [old] }))
  assert.deepEqual(w.reviews, [old])
  assert.equal(isReviewDue(old, at('2026-12-27', '23:59')), false)
  const midnight = at(old.date, '00:00')
  assert.equal(isReviewDue(old, midnight), true)
  assert.equal(markReviewed(w, old.id, midnight), true)
  assert.equal(markReviewed(w, old.id, midnight), false)
  assert.deepEqual(w.reviews, [])
  assert.equal(w.daySnapshots.length, 1)
  assert.deepEqual(w.daySnapshots[0].tasks, [])
  assert.equal(w.daySnapshots[0].date, old.date)
  assert.deepEqual(w.days, {})
})

test('editing a reminder preserves its short-month anchor until rescheduled; stopping never accepts it', () => {
  const w = blank('2027-01-31')
  const { id, layer, date } = w.reviews.find((r) => r.layer === 'projects')!
  const fields = { id, layer, date, note: 'Revisit', time: '07:45' }
  saveReminder(w, { ...fields, cadence: 'monthly' })
  assert.equal(w.reviews.length, 4)
  assert.equal(markReviewed(w, id, at(date, '07:44')), false)
  assert.equal(w.snapshots.length, 0)
  assert.equal(markReviewed(w, id, at(date, '07:45')), true)
  assert.equal(w.reviews.find((r) => r.id === id)?.date, '2027-03-31')
  saveReminder(w, { ...fields, cadence: 'quarterly', date: '2027-03-16' })
  assert.deepEqual(w.reviews.find((r) => r.id === id)?.repetition, {
    cadence: 'quarterly',
    anchor: '2027-03-16',
  })
  removeReminder(w, id)
  assert.equal(markReviewed(w, id, at('2027-04-05', '10:30')), false)
  assert.equal(w.snapshots.length, 1)
  assert.deepEqual(w.daySnapshots, [])
})

test('accepting an overdue review once saves all applied charts in the affected layer, without drafts', () => {
  const w = blank(day)
  const r = w.reviews.find((r) => r.layer === 'vision')!
  const first = w.plans.find((p) => p.layer === r.layer)!
  first.draft = 'An unapplied draft'
  const second = makePlan('vision', 'Second plan', first.source)
  w.plans.push(second)
  const original = structuredClone(w.plans)
  const clock = at('2027-12-10', '11:00')
  assert.equal(markReviewed(w, r.id, clock), true)
  assert.equal(markReviewed(w, r.id, clock), false)
  assert.deepEqual(w.plans, original)
  assert.deepEqual(
    w.snapshots.map((s) => s.planId),
    [first.id, second.id],
  )
  assert.ok(w.snapshots.every((s) => s.date === '2027-12-10' && s.note === '' && !s.source.includes('draft')))
  assert.ok(w.snapshots.every((s) => s.stamp === clock.toISOString()))
  assert.equal(parseTex(w.snapshots[0].source).today, 12)
  assert.deepEqual(w.daySnapshots, [])
  assert.equal(r.date, '2028-01-01')
  assert.deepEqual(decode(JSON.stringify(w)), w)
})

test('Monthly snapshots only the scheduled month, creating it once when not yet planned', () => {
  const w = blank(day)
  const r = w.reviews.find((r) => r.layer === 'monthly')!
  const january = workingMonth(w, '2027-01')!
  assert.equal(markReviewed(w, r.id, at('2027-01-15', '15:00')), true)
  assert.equal(w.snapshots[0].planId, january.id)
  assert.equal(r.date, '2027-02-01')
  const march = at('2027-03-05', '09:00')
  assert.equal(markReviewed(w, r.id, march), true)
  assert.equal(markReviewed(w, r.id, march), false)
  const february = workingMonth(w, '2027-02')!
  assert.deepEqual(
    w.snapshots.map((s) => s.planId),
    [february.id, january.id],
  )
  assert.equal(w.plans.filter((p) => p.layer === 'monthly').length, 2)
  assert.equal(r.date, '2027-03-15')
})

test('a late daily review freezes the scheduled outline, notes and other time without touching today', () => {
  const w = blank(day)
  const r = w.reviews.find((r) => r.layer === 'daily')!
  const task = makeTask(day, 'Read', 'toggle')
  task.hours = '0.5'
  preserveParentEntry(task)
  task.steps.push({ ...makeBlock('A page'), note: 'Saved task note', hours: '0.25', done: true })
  w.tasks.push(task, makeTask('important', 'Pending'), makeTask('2027-01-10', 'Today'))
  journalDay(w, day).note = 'Saved day note'
  w.days[day].noteColor = 'violet'
  journalDay(w, day).focus = '0.75'
  const original = structuredClone(w)
  const morning = at('2027-01-10', '08:00')
  assert.equal(markReviewed(w, r.id, morning), true)
  assert.equal(markReviewed(w, r.id, morning), false)
  assert.deepEqual(w.snapshots, [])
  assert.deepEqual(w.tasks, original.tasks)
  assert.deepEqual(w.days, original.days)
  assert.equal(w.daySnapshots.length, 1)
  task.steps[1].note = 'Edited later'
  journalDay(w, day).focus = '1'
  w.days[day].noteColor = 'blue'
  const saved = w.daySnapshots[0]
  assert.deepEqual(saved.tasks, [original.tasks[0]])
  assert.equal(saved.note, 'Saved day note')
  assert.equal(saved.noteColor, 'violet')
  assert.equal(journalEntries(w, day)[0].noteColor, 'blue')
  assert.equal(saved.focus, '0.75')
  assert.equal(saved.date, day)
  assert.equal(saved.stamp, morning.toISOString())
  assert.deepEqual(decode(JSON.stringify(w)), w)
  assert.equal(r.date, '2027-01-10') // Today's 15:00 review has not happened yet.
  assert.equal(markReviewed(w, r.id, at('2027-01-10', '15:00')), true)
  assert.equal(w.daySnapshots[0].date, '2027-01-10')
  assert.equal(r.date, '2027-01-11')
})

test('reviewing all three chart horizons leaves the journal alone', () => {
  const w = blank(day)
  journalDay(w, day).note = 'Day reflection'
  const before = journalEntries(w)
  for (const r of w.reviews.filter((r) => r.layer !== 'daily')) {
    assert.equal(markReviewed(w, r.id, at(r.date, '15:00')), true)
  }
  assert.deepEqual(w.snapshots.map((s) => s.layer).sort(), ['monthly', 'projects', 'vision'])
  assert.deepEqual(w.daySnapshots, [])
  assert.deepEqual(journalEntries(w), before)
})

test('two intentional reviews of an unchanged day stay under one date without doubling focus or notes', () => {
  const w = blank(day)
  const task = makeTask(day, 'Write', 'toggle')
  task.hours = '0.5'
  preserveParentEntry(task)
  task.steps.push({ ...makeBlock('Opening'), hours: '0.25' })
  w.tasks.push(task, makeTask('both', 'Pending work'))
  journalDay(w, day).note = 'Day reflection'
  journalDay(w, day).focus = '1'
  saveReminder(w, { layer: 'daily', date: day, time: '16:00', cadence: 'once', note: '' })
  const before = structuredClone(w.days)
  for (const r of w.reviews.filter((r) => r.layer === 'daily')) {
    assert.equal(markReviewed(w, r.id, at(day, r.time!)), true)
  }
  assert.equal(w.daySnapshots.length, 2)
  assert.deepEqual(journalEntries(w), [
    { date: day, tasks: [task], note: 'Day reflection', focus: '1', snapshots: w.daySnapshots },
  ])
  assert.deepEqual(w.days, before)
  assert.equal(dayFocus(w, day).total, '1.75')
  assert.deepEqual(journalEntries(w, 'Pending work'), [])
  assert.deepEqual(decode(JSON.stringify(w)), w)
})

test('journal search includes nested saved notes, the working day and snapshot-only dates', () => {
  const w = blank(day)
  const task = makeTask(day, 'Read')
  task.steps.push({ ...makeBlock('Chapter'), note: 'Earlier version' })
  w.tasks.push(task)
  const daily = w.reviews.find((r) => r.layer === 'daily')!
  markReviewed(w, daily.id, at(day, '15:00'))
  task.steps[0].note = 'Revised version'
  journalDay(w, day).note = 'New reflection'
  markReviewed(w, daily.id, at('2027-01-02', '15:00'))
  const before = structuredClone(w)
  assert.deepEqual(
    journalEntries(w).map((entry) => entry.date),
    ['2027-01-02', day],
  )
  assert.deepEqual(journalEntries(w, ' JanUary 2 '), [
    { date: '2027-01-02', tasks: [], note: '', focus: '', snapshots: [w.daySnapshots[0]] },
  ])
  const [match] = journalEntries(w, 'EARLIER version')
  assert.deepEqual(match.snapshots, [w.daySnapshots[1]])
  assert.deepEqual(match.tasks, [task])
  assert.equal(match.note, 'New reflection')
  assert.deepEqual(journalEntries(w, 'revised version')[0].snapshots, [])
  assert.deepEqual(journalEntries(w, 'new reflection')[0].snapshots, [])
  assert.deepEqual(w, before)
})
