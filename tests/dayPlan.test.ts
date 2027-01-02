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
  reorderTask,
  splitTask,
  sumHours,
  subtotal,
  taskTimeSummary,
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

test('duplicate keeps editable content and exact logs, not moved branches or rollover identities', () => {
  const w = blank(day)
  const root = { ...makeTask(day, 'Session', 'toggle'), note: 'Materials', copiedFrom: 'prior', done: true }
  root.folded = false
  const part = { ...makeBlock('Chapter', 'toggle'), note: 'First draft', folded: true }
  const past = { ...makeBlock('Moved'), moved: true, steps: [{ ...makeBlock('Old step'), hours: '1' }] }
  part.steps.push(
    { ...makeBlock('Write'), hours: '0.250', done: true, copiedFrom: 'original' },
    past,
    { ...makeBlock('Read'), hours: '0.00' },
    { ...makeBlock('Reference', 'note'), title: ' Reference ' },
  )
  root.steps.push(
    part,
    { ...makeBlock('Listen'), parallel: true },
    { ...makeBlock('Meal', 'heading'), meal: 'lunch' },
  )
  w.tasks = [root, makeTask(day, 'Later')]
  const before = structuredClone(w)
  assert.equal(duplicateTask(w, past.steps[0].id), undefined)
  assert.equal(duplicateTask(w, root.steps[2].id), undefined)
  assert.equal(dayFocus(w, day).total, '1.25')
  const id = duplicateTask(w, root.id)
  const copy = w.tasks[1]
  assert.equal(copy.id, id)
  assert.equal(copy.note, 'Materials')
  assert.equal(copy.folded, false)
  assert.equal(copy.steps[0].note, 'First draft')
  assert.equal(copy.steps[0].folded, true)
  const rows = [...allBlocks([copy])]
  assert.deepEqual(
    rows.map((b) => [b.title, b.kind, b.done, b.hours, b.parallel]),
    [
      ['Session', 'toggle', true, undefined, undefined],
      ['Chapter', 'toggle', false, undefined, undefined],
      ['Write', 'task', true, '0.250', undefined],
      ['Read', 'task', false, '0.00', undefined],
      [' Reference ', 'note', false, undefined, undefined],
      ['Listen', 'task', false, undefined, true],
      ['Meal', 'heading', false, undefined, undefined],
    ],
  )
  assert.ok(rows.every((b) => !b.moved && !b.copiedFrom && !b.meal))
  assert.equal(dayFocus(w, day).total, '1.5')
  assert.deepEqual(decode(JSON.stringify(w)), w) // also checks unique IDs throughout the tree
  const childId = duplicateTask(w, part.id)
  assert.deepEqual(
    root.steps.map((b) => b.id),
    [part.id, childId, ...before.tasks[0].steps.slice(1).map((b) => b.id)],
  )
  assert.equal(dayFocus(w, day).total, '1.75')
  copy.steps[0].steps[0].title = 'Independent'
  copy.steps[0].steps[0].hours = '0.5'
  assert.deepEqual(part, before.tasks[0].steps[0])
  assert.equal(dayFocus(w, day).total, '2')
})

test('a duplicate counts independently, but Plan tomorrow still carries only unfinished work without logs', () => {
  const w = blank(day)
  const root = makeTask(day, 'Session', 'toggle')
  root.steps.push(
    { ...makeBlock('Read'), hours: '1' },
    { ...makeBlock('Listen'), parallel: true },
    { ...makeBlock('Write'), done: true },
  )
  w.tasks = [root]
  const before = structuredClone(w)
  duplicateTask(w, root.id)
  const duplicated = structuredClone(w)
  assert.equal(dayFocus(w, day).total, '2')
  const history = new DayUndo()
  const edit = history.record(before, w, day)!
  assert.ok(history.restore(w, edit))
  assert.deepEqual(w, before)
  assert.ok(history.redo(w))
  assert.deepEqual(w, duplicated)
  assert.equal(planNextDay(w, day).added, 6)
  assert.equal(planNextDay(w, day).added, 0)
  const tomorrow = tasks(w, next)
  assert.deepEqual(
    [...allBlocks(tomorrow)].map((b) => b.copiedFrom),
    [...allBlocks(duplicated.tasks)].filter((b) => !b.done).map((b) => b.id),
  )
  assert.ok([...allBlocks(tomorrow)].every((b) => !b.done && !b.hours && !b.parallel))
  assert.equal(dayFocus(w, next).total, '')
  assert.deepEqual(tasks(w, day), duplicated.tasks)
  assert.deepEqual(decode(JSON.stringify(w)), w)
})

test('splitting the live title keeps the original branch and inserts a fresh sibling at either depth', () => {
  const w = blank(day)
  const root = { ...makeTask(day, 'Old', 'toggle'), note: 'Keep this', copiedFrom: 'prior', folded: true }
  const child = { ...makeBlock('Logged'), hours: '1.5', done: true, note: 'Keep too' }
  root.steps.push(child, makeBlock('Next step'))
  const later = makeTask(day, 'Later')
  w.tasks = [root, later]
  const original = structuredClone(root)
  const first = '  Read \u{1D400}'
  const id = splitTask(w, root.id, `${first}Review  `, first.length)
  assert.ok(id && id !== root.id)
  assert.deepEqual(root, { ...original, title: first.trim() })
  assert.deepEqual(w.tasks, [root, { ...makeTask(day, 'Review'), id }, later])

  const stepId = splitTask(w, child.id, 'Plan   draft', 5)
  assert.ok(stepId && stepId !== child.id)
  assert.deepEqual(root.steps, [
    { ...original.steps[0], title: 'Plan' },
    { ...makeBlock('draft'), id: stepId },
    original.steps[1],
  ])
  assert.equal(root.folded, true)
  assert.equal(dayFocus(w, day).total, '1.5')
  assert.deepEqual(decode(JSON.stringify(w)), w)
})

test('splitting does not save a partial edit at boundaries or on an ineligible row', () => {
  const w = blank(day)
  const root = makeTask('both', 'Old')
  const past = { ...makeTask(day, 'Past'), moved: true, steps: [makeBlock('Logged')] }
  const heading = makeTask(day, 'Section', 'heading')
  w.tasks = [root, past, heading]
  const before = structuredClone(w)
  const title = '  AB  '
  for (const caret of [-1, 0, 2, 2.5, 4, title.length, 10])
    assert.equal(splitTask(w, root.id, title, caret), undefined)
  assert.equal(splitTask(w, root.id, 'A\u{1D400}B', 2), undefined)
  for (const id of ['missing', past.id, past.steps[0].id, heading.id])
    assert.equal(splitTask(w, id, title, 3), undefined)
  assert.deepEqual(w, before)
})

test('reorder swaps rendered matrix roots without shifting hidden tasks or other places', () => {
  const w = blank(day)
  const first = makeTask('both', 'First')
  const hidden = { ...makeTask('both', 'Hidden'), done: true }
  const other = makeTask(day, 'Other place')
  const last = { ...makeTask('both', 'Last'), done: true, steps: [makeBlock('Pending')] }
  w.tasks = [first, hidden, other, last]
  const visible = () =>
    tasks(w, 'both')
      .filter(hasPendingWork)
      .map((b) => b.id)
  assert.equal(reorderTask(w, hidden.id, 1, visible()), false)
  assert.equal(reorderTask(w, first.id, -1, visible()), false)
  assert.equal(reorderTask(w, first.id, 1, visible()), true)
  assert.deepEqual(w.tasks, [last, hidden, other, first])
  assert.equal(reorderTask(w, first.id, -1, visible()), true)
  assert.deepEqual(w.tasks, [first, hidden, other, last])
})

test('reorder keeps logged subtrees and provenance intact and never changes depth', () => {
  const w = blank(day)
  const parent = makeTask(day, 'Parent', 'toggle')
  const a = { ...makeBlock('First'), done: true, hours: '0.25', copiedFrom: 'previous' }
  const b = { ...makeBlock('Second'), steps: [{ ...makeBlock('Nested'), hours: '1' }] }
  parent.steps.push(a, b)
  w.tasks = [parent]
  const before = structuredClone(parent)
  assert.equal(reorderTask(w, a.id, 1, [a.id, b.steps[0].id]), false)
  assert.equal(reorderTask(w, parent.id, 1, [parent.id, a.id]), false)
  assert.equal(reorderTask(w, b.id, -1, [a.id, b.id]), true)
  assert.deepEqual(parent, { ...before, steps: before.steps.reverse() })
  assert.equal(dayFocus(w, day).total, '1.25')
})

test('reorder cannot cross headings, meals or historical rows even if omitted from the supplied IDs', () => {
  const w = blank(day)
  beginDay(w, day)
  const [lunch] = w.tasks
  const a = makeTask(day, 'First')
  const b = makeTask(day, 'Second')
  const past = { ...makeTask(day, 'Past'), moved: true, steps: [makeBlock('One'), makeBlock('Two')] }
  for (const barrier of [lunch, makeTask(day, 'Section', 'heading'), past]) {
    w.tasks = [a, barrier, b]
    const before = structuredClone(w)
    const ids = w.tasks.map((t) => t.id)
    assert.equal(reorderTask(w, a.id, 1, ids), false)
    assert.equal(reorderTask(w, barrier.id, -1, ids), false)
    assert.equal(reorderTask(w, b.id, -1, [a.id, b.id]), false)
    assert.deepEqual(w, before)
  }
  const steps = past.steps.map((t) => t.id)
  assert.equal(reorderTask(w, steps[0], 1, steps), false)
  assert.deepEqual(
    past.steps.map((t) => t.id),
    steps,
  )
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

test('time summary prefers numeric entries including zero over nested Parallel, without changing totals', () => {
  const w = blank(day)
  const root = makeTask(day, 'Parent')
  const branch = { ...makeBlock('Branch'), folded: true }
  branch.steps.push(makeBlock('Unrecorded'))
  root.steps.push(branch)
  w.tasks = [root]
  assert.equal(taskTimeSummary(root), '– h')
  branch.steps.push({ ...makeBlock('Listen'), done: true, parallel: true })
  assert.equal(taskTimeSummary(root), 'Parallel')
  assert.equal(subtotal(root), '')
  assert.equal(dayFocus(w, day).total, '')
  root.steps.push({ ...makeBlock('Zero'), hours: '0.00' })
  assert.equal(taskTimeSummary(root), '0 h')
  branch.steps.push({ ...makeBlock('Read'), hours: '1.25' }, { ...makeBlock('Write'), hours: '0.25' })
  assert.equal(taskTimeSummary(root), '1.5 h')
  assert.equal(subtotal(root), '1.5')
  assert.equal(dayFocus(w, day).total, '1.5')
})

test('nested drag and paste targets preserve children and reject cycles before modifying data', () => {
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
  for (const target of [child, nested]) {
    const after = originalPosition(locate(w, target.id)!)
    assert.throws(() => move(w, root.id, after), /itself/)
  }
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
