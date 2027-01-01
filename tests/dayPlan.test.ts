import assert from 'node:assert/strict'
import { test } from 'node:test'
import { shiftDay, planningDate } from '../src/calendar.ts'
import { axisFor } from '../src/horizons.ts'
import { parseTex } from '../src/tex.ts'
import {
  dayFocus,
  deleteBlock,
  duplicateTask,
  freshDay,
  hasPendingWork,
  indentParent,
  insert,
  locate,
  move,
  originalPosition,
  planNextDay,
  remove,
  sumHours,
  subtotal,
  beginDay,
} from '../src/dayPlan.ts'
import { DayUndo } from '../src/dayUndo.ts'
import { mobileDay } from '../src/portable.ts'
import {
  allBlocks,
  blank,
  decode,
  journalDay,
  makeBlock,
  makeTask,
  preserveParentEntry,
  type Workspace,
} from '../src/workspace.ts'

const day = '2027-01-01',
  next = shiftDay(day, 1)
const tasks = (w: Workspace, d: string) => w.tasks.filter((x) => x.place === d)

test('the release calendar starts in 2027, then follows real dates without changing authored dates', () => {
  assert.equal(planningDate('2026-12-28'), day)
  assert.equal(planningDate('2028-03-30'), '2028-03-30')
  const w = blank('2026-12-28')
  assert.deepEqual(
    w.plans.map((p) => parseTex(p.source).last),
    [60, 24, 31],
  )
  assert.ok(w.plans.every((p) => axisFor(p.layer, parseTex(p.source))?.start === '2027-01'))
  assert.ok(w.reviews.every((r) => r.date >= '2027-01-01'))
  assert.equal(w.tasks.length, 0)
})

test('duplicate keeps editable content, not logs, moved branches or rollover identities', () => {
  const w = blank(day)
  const root = { ...makeTask(day, 'Session', 'toggle'), note: 'Materials', copiedFrom: 'prior', done: true }
  const part = { ...makeBlock('Chapter', 'toggle'), note: 'First draft', folded: true }
  const past = { ...makeBlock('Moved'), moved: true, steps: [{ ...makeBlock('Old step'), hours: '1' }] }
  part.steps.push({ ...makeBlock('Write'), hours: '0.25', done: true, copiedFrom: 'original' }, past)
  root.steps.push(
    part,
    { ...makeBlock('Listen'), parallel: true },
    { ...makeBlock('Meal', 'heading'), meal: 'lunch' },
  )
  w.tasks = [root, makeTask(day, 'Later')]
  const before = structuredClone(w)
  assert.equal(duplicateTask(w, past.steps[0].id), undefined)
  assert.equal(duplicateTask(w, root.steps[2].id), undefined)
  const id = duplicateTask(w, root.id)
  const copy = w.tasks[1]
  assert.equal(copy.id, id)
  assert.equal(copy.note, 'Materials')
  assert.equal(copy.steps[0].note, 'First draft')
  const rows = [...allBlocks([copy])]
  assert.deepEqual(
    rows.map((b) => b.title),
    ['Session', 'Chapter', 'Write', 'Listen', 'Meal'],
  )
  assert.ok(rows.every((b) => !b.done && !b.hours && !b.parallel && !b.moved && !b.copiedFrom && !b.meal))
  assert.equal(dayFocus(w, day).total, '1.25')
  assert.deepEqual(decode(JSON.stringify(w)), w) // also checks unique IDs throughout the tree
  const childId = duplicateTask(w, part.id)
  assert.deepEqual(
    root.steps.map((b) => b.id),
    [part.id, childId, ...before.tasks[0].steps.slice(1).map((b) => b.id)],
  )
  copy.steps[0].steps[0].title = 'Independent'
  assert.equal(part.steps[0].title, 'Write')
  assert.equal(dayFocus(w, day).total, '1.25')
})

test('indent uses visible siblings in this meal section and skips historical records', () => {
  const w = blank(day)
  beginDay(w, day)
  const [lunch, dinner] = w.tasks
  const first = { ...makeTask(day, 'Prepare'), hours: '1' }
  const past = { ...makeTask(day, 'Past'), moved: true }
  const second = { ...makeTask(day, 'Review'), hours: '0.5' }
  w.tasks = [makeTask(day, 'Before'), lunch, first, past, second, dinner, makeTask(day, 'After')]
  assert.equal(indentParent(w.tasks, 0), undefined)
  assert.equal(indentParent(w.tasks, 2), undefined)
  assert.equal(indentParent(w.tasks, 6), undefined)
  const parent = indentParent(w.tasks, 4)
  assert.equal(parent, first.id)
  move(w, second.id, { place: day, parent })
  assert.equal(locate(w, second.id)?.parent?.id, first.id)
  assert.equal(subtotal(first), '1.5')
  assert.equal(dayFocus(w, day).total, '1.5')

  const visible = makeTask('both', 'Visible')
  const hidden = { ...makeTask('both', 'Completed'), done: true }
  const last = makeTask('both', 'Last')
  w.tasks = [visible, hidden, last]
  assert.equal(indentParent(w.tasks.filter(hasPendingWork), 1), visible.id)
  const copy = duplicateTask(w, visible.id)
  assert.deepEqual(
    w.tasks.map((t) => t.id),
    [visible.id, copy, hidden.id, last.id],
  )
})

test('deleting the final task and marking the date cleared are one undoable change', () => {
  const w = blank(day)
  w.tasks = [makeTask(day, 'Only task'), makeTask('both', 'Matrix task')]
  const before = structuredClone(w)
  const history = new DayUndo()
  deleteBlock(w, w.tasks[0].id)
  assert.equal(freshDay(w, day), false)
  const entry = history.record(before, w, day)!
  assert.ok(history.restore(w, entry))
  assert.deepEqual(w, before)
  deleteBlock(w, w.tasks[1].id)
  assert.deepEqual(w.days, {})
})

test('tomorrow is a filtered independent copy with attachments, nesting and no time logs', () => {
  const w = blank(day)
  const root = makeTask(day, 'Session', 'toggle')
  root.hours = '1.5'
  preserveParentEntry(root)
  root.note = 'bring notes'
  root.folded = true
  const child = makeBlock('Outline', 'toggle')
  child.steps.push({ ...makeBlock('Open item'), hours: '0.5' }, { ...makeBlock('Closed item'), done: true })
  root.steps.push(child, { ...makeBlock('Finished work'), done: true })
  const closedParent = { ...makeTask(day, 'Parent'), done: true, steps: [makeBlock('Still open')] }
  w.tasks = [
    makeTask(day, 'Morning', 'heading'),
    root,
    makeTask(day, 'Reminder', 'note'),
    closedParent,
    makeTask('important', 'Shared'),
    makeTask(next, 'Pre-booked'),
  ]
  journalDay(w, day).note = 'private reflection'
  journalDay(w, day).focus = '0.25'
  journalDay(w, next).note = 'prewritten'
  journalDay(w, next).focus = '0.5'
  const original = structuredClone(w)
  assert.equal(planNextDay(w, day).date, next)
  assert.deepEqual(tasks(w, day), tasks(original, day))
  assert.deepEqual(w.days, original.days)
  const copied = tasks(w, next)
  assert.deepEqual(
    [...allBlocks(copied)].map((t) => t.title),
    ['Pre-booked', 'Morning', 'Session', 'Outline', 'Open item', 'Reminder', 'Still open'],
  )
  assert.equal(copied[2].note, 'bring notes')
  assert.equal(copied[2].folded, true)
  assert.ok([...allBlocks(copied)].every((b) => !b.hours))
  assert.deepEqual(tasks(w, 'important'), tasks(original, 'important'))
  assert.equal(dayFocus(w, day).total, '2.25')
  assert.equal(dayFocus(w, next).total, '0.5')
  const grandchild = copied[2].steps[0].steps[0]
  grandchild.title = 'Made more specific'
  grandchild.hours = '0.1'
  assert.equal(child.steps[0].title, 'Open item')
  assert.equal(dayFocus(w, next).total, '0.6')
  assert.deepEqual(decode(JSON.stringify(w)), w)
})

test('running the copy again keeps edits, preserves deliberate duplicate labels and adds new descendants once', () => {
  const w = blank(day)
  w.tasks = [makeTask(day, 'Same'), makeTask(day, 'Same'), makeTask(next, 'Same')]
  assert.equal(planNextDay(w, day).added, 2)
  tasks(w, next)[1].title = 'Changed tomorrow'
  w.tasks[0].steps.push(makeBlock('Added after first copy'))
  assert.equal(planNextDay(w, day).added, 1)
  assert.equal(planNextDay(w, day).added, 0)
  assert.deepEqual(
    tasks(w, next).map((t) => t.title),
    ['Same', 'Changed tomorrow', 'Same'],
  )
  assert.equal(tasks(w, next)[1].steps[0].title, 'Added after first copy')
  assert.equal(planNextDay(w, next).added, 4)
  assert.throws(() => planNextDay(w, '9999-12-31'), /next date/)
})

test('repeating the copy picks up new children even when the destination parent has been checked', () => {
  const w = blank(day)
  const root = makeTask(day, 'Morning', 'toggle')
  w.tasks.push(root)
  planNextDay(w, day)
  const tomorrow = tasks(w, next)[0]
  tomorrow.done = true
  root.steps.push(makeBlock('New item'))
  assert.equal(planNextDay(w, day).added, 1)
  assert.equal(planNextDay(w, day).added, 0)
  assert.equal(tomorrow.done, true)
  assert.equal(tomorrow.steps[0].copiedFrom, root.steps[0].id)
  assert.equal(tomorrow.steps[0].done, false)
})

test('new tasks on a repeated copy keep their section without moving unrelated entries', () => {
  const w = blank(day)
  const morning = makeTask(day, 'Morning', 'heading')
  const evening = makeTask(day, 'Evening', 'heading')
  w.tasks = [makeTask(next, 'Booked'), morning, evening]
  planNextDay(w, day)
  insert(w, makeBlock('Breakfast'), { place: day, before: evening.id })
  insert(w, makeBlock('Walk'), { place: day, before: evening.id })
  assert.equal(planNextDay(w, day).added, 2)
  assert.deepEqual(
    tasks(w, next).map((t) => t.title),
    ['Booked', 'Morning', 'Breakfast', 'Walk', 'Evening'],
  )
  assert.equal(planNextDay(w, day).added, 0)
})

test('the copy prompt only appears for work that would carry over', () => {
  const parent = { ...makeTask(day, 'Checked'), done: true }
  parent.steps.push({ ...makeBlock('Also checked'), done: true })
  assert.equal(hasPendingWork(parent), false)
  parent.steps[0].steps.push(makeBlock('Still open'))
  assert.equal(hasPendingWork(parent), true)
})

test('missing root fields or missing v2 descendants are damage, not legacy defaults', () => {
  const w = blank(day)
  const root = makeTask(day, 'Parent')
  for (const version of [1, 2, 3, 4]) {
    const base = version >= 3 ? w : { ...w, theme: undefined, daySnapshots: undefined, reviews: [] }
    assert.doesNotThrow(() => decode(JSON.stringify({ ...base, version, tasks: [root] })))
    for (const key of ['kind', 'note', 'steps']) {
      assert.throws(
        () => decode(JSON.stringify({ ...base, version, tasks: [{ ...root, [key]: undefined }] })),
        /compatible planning backup/,
      )
    }
  }
  assert.throws(
    () =>
      decode(
        JSON.stringify({ ...w, tasks: [{ ...root, steps: [{ ...makeBlock('Child'), steps: undefined }] }] }),
      ),
    /steps/,
  )
})

test('focus sums exact individual entries regardless of completion or collapsed descendants, not the matrix', () => {
  assert.equal(sumHours(['0.1', '0.2', '0.05']), '0.35')
  assert.equal(sumHours(['11.', '09.0000']), '20')
  assert.equal(sumHours(['', undefined]), '')
  assert.equal(sumHours(['', '0']), '0')
  const w = blank(day)
  const a = makeTask(day, 'Write')
  a.folded = true
  a.hours = '1.25'
  preserveParentEntry(a)
  a.steps.push({ ...makeBlock('Read'), hours: '0.5', done: true })
  w.tasks = [a, { ...makeTask('urgent', 'Buy'), hours: '1.0' }]
  assert.equal(dayFocus(w, day).total, '1.75')
  a.done = true
  assert.equal(dayFocus(w, day).total, '1.75')
  assert.throws(() => move(w, a.id, { place: 'urgent' }), /No unfinished work/)
  assert.equal(dayFocus(w, day).total, '1.75')
  remove(w, a.steps[1].id)
  assert.equal(dayFocus(w, day).total, '1.25')
})

test('nested drag targets preserve children and reject cycles before modifying data', () => {
  const w = blank(day)
  const root = makeTask('both', 'Start')
  w.tasks.push(root)
  const child = makeBlock('Second'),
    nested = makeBlock('Third')
  insert(w, child, { place: 'both', parent: root.id })
  insert(w, nested, { place: 'both', parent: child.id })
  assert.equal(root.kind, 'toggle')
  assert.equal(child.kind, 'toggle')
  const before = JSON.stringify(w)
  assert.throws(() => move(w, root.id, { place: 'both', parent: nested.id }), /itself/)
  assert.equal(JSON.stringify(w), before)
  move(w, root.id, { place: day })
  assert.equal(locate(w, nested.id)?.place, day)
  assert.deepEqual(
    w.tasks.map((t) => t.title),
    ['Start', 'Lunch', 'Dinner'],
  )
  move(w, nested.id, { place: day, before: root.id })
  assert.equal(w.tasks[0].title, 'Third')
  move(w, nested.id, { place: day, parent: child.id })
  assert.equal(locate(w, nested.id)?.parent?.title, 'Second')
  assert.deepEqual(w, decode(JSON.stringify(w)))
})

test('moving a scheduled matrix step back preserves existing meals, checklist parent and order', () => {
  const w = blank(day)
  const root = makeTask('both', 'Checklist')
  const step = makeBlock('Only step')
  root.steps.push(step)
  w.tasks.push(root)
  beginDay(w, day)
  const initial = structuredClone(w)
  const previous = originalPosition(locate(w, step.id)!)
  move(w, step.id, { place: day })
  move(w, step.id, previous)
  assert.deepEqual(w, initial)
})

test('version one backups keep daily logs and former flat steps; deep mobile export is escaped without hours', () => {
  const old = {
    ...blank(day),
    theme: undefined,
    daySnapshots: undefined,
    reviews: [],
    version: 1,
    tasks: [{ ...makeTask(day, 'First'), steps: [{ id: 'old', title: 'Prior step', done: false }] }],
    days: { [day]: { note: 'My reflection', focus: '4.5' } },
  }
  const w = decode(JSON.stringify(old))
  assert.equal(w.version, 4)
  assert.equal(dayFocus(w, day).total, '4.5')
  assert.equal(w.tasks[0].steps[0].kind, 'task')
  insert(w, { ...makeBlock('<img src=test>'), hours: '5.75' }, { place: day, parent: 'old' })
  const html = mobileDay(w, day)
  assert.match(html, /&lt;img src=test&gt;/)
  assert.doesNotMatch(html, /My reflection|4\.5|5\.75|<img/)
  const bad = structuredClone(w)
  bad.tasks[0].steps[0].steps[0].id = bad.tasks[0].id
  assert.throws(() => decode(JSON.stringify(bad)), /Duplicate ID/)
})

test('tomorrow’s unfinished task can return to the matrix without losing time or being copied twice', () => {
  const w = blank(day)
  const root = { ...makeTask(day, 'Project'), hours: '2' }
  w.tasks.push(root)
  planNextDay(w, day)
  const copy = tasks(w, next)[0]
  copy.hours = '0'
  move(w, copy.id, { place: 'important' })
  assert.equal(tasks(w, 'important')[0].hours, undefined)
  assert.equal(dayFocus(w, day).total, '2')
  assert.equal(dayFocus(w, next).total, '')
  assert.equal(planNextDay(w, day).added, 0)
  assert.equal(tasks(w, next).length, 0)
  insert(w, makeBlock('Late addition'), { place: day, parent: root.id })
  assert.equal(planNextDay(w, day).added, 1)
  assert.equal(tasks(w, next)[0].title, 'Late addition')
  assert.equal(planNextDay(w, day).added, 0)
})

test('direct moves leave dated logs, completed work and Parallel behind and move only pending descendants', () => {
  for (const place of ['urgent', next]) {
    const w = blank(day)
    const root = { ...makeTask(day, 'Project'), hours: '2', note: 'Reference' }
    w.tasks.push(root)
    const child = { ...makeBlock('Chapter'), hours: '0.1' }
    insert(w, child, { place: day, parent: root.id })
    insert(w, { ...makeBlock('Read'), hours: '0.2' }, { place: day, parent: child.id })
    insert(w, { ...makeBlock('Listen'), parallel: true }, { place: day, parent: child.id })
    assert.equal(subtotal(root), '2.3')
    assert.equal(subtotal(child), '0.3')
    assert.equal(dayFocus(w, day).logged.length, 3)
    assert.equal(move(w, root.id, { place }), 'continued')
    assert.equal(root.moved, true)
    assert.equal(hasPendingWork(root), false)
    assert.equal(dayFocus(w, day).total, '2.3')
    assert.equal(dayFocus(w, next).total, '')
    const pending = tasks(w, place)[0]
    assert.equal(pending.note, 'Reference')
    assert.equal(pending.copiedFrom, root.id)
    const rows = [...allBlocks([pending])]
    assert.deepEqual(
      rows.map((b) => b.title),
      ['Project', 'Chapter', 'Read', 'Listen'],
    )
    assert.ok(rows.every((b) => !b.done && !b.hours && !b.parallel && !b.moved))
    assert.throws(() => move(w, child.id, { place }), /past work/)
    assert.equal(planNextDay(w, day).added, 0)
    const phone = mobileDay(w, day)
    assert.match(phone, /Moved/)
    assert.doesNotMatch(phone, /☐|Parallel|0\.2 h/)
    assert.deepEqual(decode(JSON.stringify(w)), w)
  }
})

test('same-day nesting and repeated rollover preserve time on the destination parent exactly once', () => {
  const w = blank(day)
  const root = makeTask(day, 'Workshop')
  w.tasks.push(root)
  planNextDay(w, day)
  const copy = tasks(w, next)[0]
  copy.hours = '1.25'
  insert(w, makeBlock('Outline'), { place: day, parent: root.id })
  assert.equal(planNextDay(w, day).added, 1)
  assert.equal(planNextDay(w, day).added, 0)
  assert.equal(copy.hours, undefined)
  assert.deepEqual(
    copy.steps.map((b) => [b.title, b.done]),
    [
      ['Workshop', true],
      ['Outline', false],
    ],
  )
  const part = { ...makeTask(next, 'Notes'), hours: '0.5' }
  w.tasks.push(part)
  copy.steps[1].hours = '0.25'
  move(w, part.id, { place: next, parent: copy.steps[1].id })
  assert.equal(subtotal(copy), '2')
  assert.equal(dayFocus(w, next).total, '2')
  assert.deepEqual(decode(JSON.stringify(w)), w)
  for (const invalid of [{ hours: '1' }, { parallel: true }]) {
    Object.assign(copy.steps[1], invalid)
    assert.throws(() => decode(JSON.stringify(w)), /without subtasks/)
    delete copy.steps[1].hours
  }
})

test('moving a mixed checklist leaves finished tasks behind, even before logging any hours', () => {
  const w = blank(day)
  const root = makeTask(day, 'Checklist')
  root.steps.push({ ...makeBlock('Finished'), done: true }, makeBlock('Pending'))
  w.tasks.push(root)
  move(w, root.id, { place: 'both' })
  assert.equal(root.moved, true)
  assert.deepEqual(
    tasks(w, 'both')[0].steps.map((s) => s.title),
    ['Pending'],
  )
  assert.equal(dayFocus(w, day).total, '')
  assert.equal(planNextDay(w, day).added, 0)
})

test('promoted siblings stay in order ahead of fresh meals when moving a checked parent', () => {
  const w = blank(day)
  const root = makeTask(day, 'Workshop')
  root.done = true
  root.steps.push({ ...makeBlock('Plan'), hours: '2' }, makeBlock('Present'))
  w.tasks.push(root)
  move(w, root.id, { place: next })
  assert.deepEqual(
    tasks(w, next).map((t) => t.title),
    ['Plan', 'Present', 'Lunch', 'Dinner'],
  )
  assert.equal(dayFocus(w, day).total, '2')
  assert.equal(dayFocus(w, next).total, '')
})
