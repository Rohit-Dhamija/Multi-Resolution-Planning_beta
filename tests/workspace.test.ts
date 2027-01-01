import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { move } from '../src/dayPlan.ts'
import {
  calendarDays,
  daysIn,
  monthGap,
  nextReview,
  shiftDay,
  shiftMonth,
  validDay,
} from '../src/calendar.ts'
import { axisFor, currentSlot, slotKey, template } from '../src/horizons.ts'
import { addBar, parseTex, setToday } from '../src/tex.ts'
import {
  blank,
  decode,
  journalDay,
  makeBlock,
  makePlan,
  makeTask,
  preserveParentEntry,
  recordedDays,
  snapshotOf,
  workingSource,
  workspaceVersion,
} from '../src/workspace.ts'
import { mobileDay } from '../src/portable.ts'

test('opt-in reviews advance from the original day without drifting or requiring overdue clicks', () => {
  assert.equal(nextReview('2027-01-31', 'monthly', '2027-01-31'), '2027-02-28')
  assert.equal(nextReview('2027-01-31', 'monthly', '2027-02-28'), '2027-03-31')
  assert.equal(nextReview('2027-08-31', 'sixMonths', '2027-10-15'), '2028-02-29')
  assert.equal(nextReview('2027-01-18', 'monthly', '2029-12-12'), '2029-12-18')
  assert.equal(nextReview('2027-01-01', 'daily', '2028-02-28'), '2028-02-29')
})

test('calendar math works across year boundaries, leap days and daylight-saving changes', () => {
  assert.equal(shiftDay('2026-12-31', 1), '2027-01-01')
  assert.equal(shiftDay('2028-03-01', -1), '2028-02-29')
  assert.equal(shiftDay('2026-03-08', 1), '2026-03-09')
  assert.equal(shiftDay('2026-11-01', -1), '2026-10-31')
  assert.equal(daysIn('2100-02'), 28)
  assert.equal(shiftMonth('2026-01-31', 1), '2026-02')
  assert.equal(monthGap('2026-03', '2027-02'), 11)
  assert.equal(calendarDays('2026-12')[0], '2026-11-30')
  assert.equal(validDay('2026-02-29'), false)
  assert.equal(validDay('2028-02-29'), true)
})
test('every calendar month generates the correct number of days and a marker only inside its range', () => {
  for (let i = -12; i < 24; i++) {
    const month = shiftMonth('2028-01', i)
    const c = parseTex(template('monthly', month, 0, '2028-02-11'))
    assert.equal(c.last, daysIn(month))
    assert.equal(c.today, i === 1 ? 11 : undefined)
    assert.equal(c.headers[2].length, c.last)
    assert.equal(
      c.headers[2][0].label,
      new Date(month + '-01T12:00:00').toLocaleDateString('en-US', { weekday: 'short' }),
    )
    assert.ok(c.headers.every((row) => row.reduce((n, t) => n + t.span, 0) === c.last))
    assert.deepEqual(axisFor('monthly', c), { unit: 'day', start: month })
  }
})
test('partial quarters, financial years and single month planning map back to their original months', () => {
  for (const [start, count] of [
    ['2025-02', 1],
    ['2026-03', 37],
    ['2024-10', 36],
    ['2026-12', 60],
  ] as const) {
    const c = parseTex(template('projects', start, count, '2026-12-11'))
    const axis = axisFor('projects', c)
    assert.equal(slotKey(axis, 1), start)
    assert.equal(slotKey(axis, count), shiftMonth(start, count - 1))
    assert.equal(currentSlot(axis, start + '-01'), 1)
  }
})
test('imported markers keep their authored dates and arbitrary slots do not imply a calendar', () => {
  const arbitrary = parseTex('\\begin{ganttchart}{2}{9}\\end{ganttchart}')
  assert.equal(axisFor('projects', arbitrary), null)
  for (const [name, layer, expected] of [
    ['cloud-orchard', 'projects', '2035-02'],
    ['moon-pears', 'monthly', '2035-02-17'],
  ] as const) {
    const source = readFileSync(new URL(`./fixtures/${name}.tex`, import.meta.url), 'utf8')
    const plan = makePlan(layer, name, source)
    assert.equal(workingSource(plan, '2035-01-02'), source)
    const chart = parseTex(source)
    assert.ok(chart.today !== undefined)
    assert.equal(slotKey(axisFor(layer, chart), chart.today), expected)
  }
})
test('clean workspace has no embedded personal content and a snapshot remains independent of later edits', () => {
  const w = blank('2027-02-03')
  assert.equal(w.tasks.length, 0)
  assert.equal(w.plans.length, 3)
  assert.ok(w.plans.every((p) => parseTex(p.source).rows.length === 0))
  const p = w.plans[2]
  const copy = snapshotOf(p, 'before', '2027-02-03', '2027-02-03')
  w.snapshots.push(copy)
  p.source = addBar(parseTex(p.source), 'Read & write', 2, 5)
  p.source = setToday(parseTex(p.source), 11)
  p.draft = '\\unclosed{' // invalid work in progress must not damage the applied source
  assert.deepEqual(decode(JSON.stringify(w)), w)
  assert.equal(parseTex(copy.source).today, 3)
  assert.equal(parseTex(p.source).today, 11)
  assert.equal(parseTex(copy.source).rows.length, 0)
})
test('restore rejects malformed, wrong-version, duplicate and incomplete data before replacing anything', () => {
  const w = blank('2026-12-01')
  for (const invalid of [
    null,
    [],
    { ...w, version: 6 },
    { ...w, extra: 'no' },
    { ...w, plans: w.plans.slice(1) },
    { ...w, plans: w.plans.concat(w.plans[0]) },
    { ...w, days: { '2026-02-30': { focus: '5', note: '' } } },
    { ...w, days: { '2026-01-01': { focus: '-1', note: '' } } },
  ])
    assert.throws(() => decode(JSON.stringify(invalid)))
  w.plans[0].source = '\\input{other}'
  assert.throws(() => decode(JSON.stringify(w)))
  assert.throws(() => decode('{'))
})
test('only format 5 accepts custom RGB on either a live plan or a saved snapshot', () => {
  const day = '2027-01-02'
  const w = blank(day)
  w.snapshots.push(snapshotOf(w.plans[0], 'Earlier', day, day))
  for (const chart of [w.plans[0], w.snapshots[0]]) {
    const group = { id: 'group', name: 'Practice', rows: [] }
    for (const version of [1, 2, 3, 4]) {
      const base = version < 3 ? { ...w, theme: undefined, daySnapshots: undefined } : w
      chart.groups = [{ ...group, color: 'amber' }]
      const classic = decode(JSON.stringify({ ...base, version }))
      assert.equal(workspaceVersion(classic), 4)
      assert.deepEqual(classic, w)
      chart.groups[0].color = '#Fd0Aa5'
      assert.throws(() => decode(JSON.stringify({ ...base, version })), /color/)
    }
    const next = { ...w, version: workspaceVersion(w) }
    assert.equal(next.version, 5)
    assert.deepEqual(decode(JSON.stringify(next)), next)
    for (const color of ['#fff', '#12345678', '#12abx0', 'ABCDEF', '#123456 ', '#123456\n', 'red', 0, null]) {
      Object.assign(chart.groups![0], { color })
      assert.throws(() => decode(JSON.stringify(next)), /color/)
      assert.throws(() => workspaceVersion(next), /color/)
    }
    delete chart.groups
    assert.equal(workspaceVersion(next), 5)
    assert.equal(workspaceVersion(w, next.version), 5)
    assert.deepEqual(decode(JSON.stringify(next)), next)
  }
})

test('a first child preserves the previous entry once without copying notes or provenance', () => {
  for (const value of [{ hours: '0' }, { hours: '0.50' }, { parallel: true }]) {
    const parent = { ...makeBlock('Edited'), note: 'Keep here', copiedFrom: 'source', moved: true }
    Object.assign(parent, value)
    preserveParentEntry(parent, 'Original')
    preserveParentEntry(parent)
    assert.equal('hours' in parent, false)
    assert.equal('parallel' in parent, false)
    assert.equal(parent.done, false)
    assert.equal(parent.note, 'Keep here')
    assert.equal(parent.copiedFrom, 'source')
    assert.equal(parent.moved, true)
    const [{ id }] = parent.steps
    assert.ok(id && id !== parent.id)
    assert.deepEqual(parent.steps, [
      { id, title: 'Original', kind: 'task', note: '', done: true, steps: [], ...value },
    ])
  }
  for (const item of [
    makeBlock('Empty'),
    { ...makeBlock('Blank', 'toggle'), hours: '' },
    { ...makeBlock('Section', 'heading'), hours: '1' },
    { ...makeBlock('Text', 'note'), parallel: true },
  ]) {
    const original = structuredClone(item)
    preserveParentEntry(item)
    assert.deepEqual(item, original)
  }
})

test('v1 keeps flat child identities and defaults only the missing fields', () => {
  const day = '2027-01-02'
  const { plans, welcome, snapshots, reviews, days } = blank(day)
  const child = { id: 'step', title: 'Page', done: true }
  const task = { ...makeTask(day, 'Read'), steps: [child] }
  const old = { version: 1, plans, welcome, snapshots, reviews, days, tasks: [task] }
  const restored = decode(JSON.stringify(old))
  assert.equal(restored.version, 4)
  assert.equal(restored.theme, 'light')
  assert.deepEqual(restored.daySnapshots, [])
  assert.deepEqual(restored.tasks, [{ ...task, steps: [{ ...child, kind: 'task', note: '', steps: [] }] }])
})

test('v2 and v3 imports move live parent hours to completed leaves without rewriting frozen reviews', () => {
  const day = '2027-01-02'
  const w = blank(day)
  const leaf = { ...makeBlock('Read'), hours: '1.25' }
  const nested = { ...makeBlock('Chapter', 'toggle'), hours: '0', steps: [leaf] }
  const root = { ...makeTask(day, 'Book'), note: 'Retain', hours: '0.5', steps: [nested] }
  w.tasks = [root]
  w.theme = 'dark'
  w.snapshots.push(snapshotOf(w.plans[0], 'Original', day, day))
  w.daySnapshots.push({
    id: 'review',
    tasks: [root],
    date: day,
    stamp: `${day}T12:00:00Z`,
    note: '',
    focus: '',
  })
  for (const version of [2, 3]) {
    const old = version === 2 ? { ...w, theme: undefined, daySnapshots: undefined } : w
    const restored = decode(JSON.stringify({ ...old, version }))
    assert.equal(restored.version, 4)
    assert.equal(restored.theme, version === 2 ? 'light' : 'dark')
    assert.deepEqual(restored.snapshots, w.snapshots)
    assert.deepEqual(restored.daySnapshots, version === 2 ? [] : w.daySnapshots)
    const [book] = restored.tasks
    const [bookEntry, chapter] = book.steps
    const [chapterEntry, originalLeaf] = chapter.steps
    assert.equal(book.id, root.id)
    assert.equal(book.kind, 'task')
    assert.equal(book.note, 'Retain')
    assert.equal(book.hours, undefined)
    assert.equal(chapter.id, nested.id)
    assert.equal(chapter.kind, 'toggle')
    assert.equal(chapter.hours, undefined)
    assert.deepEqual(originalLeaf, leaf)
    assert.deepEqual(
      [bookEntry, chapterEntry].map((entry) => [entry.title, entry.hours, entry.done]),
      [
        ['Book', '0.5', true],
        ['Chapter', '0', true],
      ],
    )
    assert.deepEqual(decode(JSON.stringify(restored)), restored)
  }
})

test('v4 and v5 accept true day flags on dated subtrees, including daily snapshots', () => {
  const day = '2027-01-02'
  const w = blank(day)
  assert.equal(w.version, 4)
  const leaf = { ...makeBlock('Read'), parallel: true }
  const subtree = { ...makeBlock('Chapter', 'heading'), moved: true, steps: [leaf] }
  const root = { ...makeTask(day, 'Book'), steps: [subtree] }
  w.tasks = [root, { ...makeTask(day, 'Other', 'toggle'), moved: true, hours: '1' }]
  w.daySnapshots.push({
    id: 'review',
    tasks: [root],
    date: day,
    stamp: `${day}T12:00:00Z`,
    note: '',
    focus: '',
  })
  assert.deepEqual(decode(JSON.stringify(w)), w)
  const upgraded = { ...w, version: 5 }
  assert.deepEqual(decode(JSON.stringify(upgraded)), upgraded)
  for (const invalid of [
    { parallel: false },
    { parallel: 'true' },
    { moved: false },
    { moved: day },
    { moved: true, movedTo: day },
    { parallel: true, hours: '0' },
    { parallel: true, hours: '1.5' },
    { parallel: true, kind: 'note' },
  ]) {
    const child = { ...makeBlock('Child'), ...invalid }
    const nested = { ...makeTask(day, 'Parent'), steps: [child] }
    assert.throws(() => decode(JSON.stringify({ ...w, tasks: [{ ...child, place: day }] })))
    assert.throws(() => decode(JSON.stringify({ ...w, tasks: [nested] })))
    const review = { ...w.daySnapshots[0], tasks: [nested] }
    assert.throws(() => decode(JSON.stringify({ ...w, daySnapshots: [review] })))
  }
  for (const invalid of [
    { ...w, tasks: [{ ...root, place: 'both' }] },
    { ...w, version: 3, tasks: [] },
    { ...w, version: 3, daySnapshots: [] },
    { ...w, version: 2, theme: undefined, daySnapshots: undefined },
  ])
    assert.throws(() => decode(JSON.stringify(invalid)))
})

test('task moves preserve identity, attached steps, order and unrelated days', () => {
  const day = '2027-01-02'
  const w = blank(day)
  const a = makeTask(day, 'Two'),
    b = makeTask('both', 'One'),
    c = makeTask('2027-01-03', 'Other')
  b.steps.push({ id: 'abc', title: 'Subtask', kind: 'task', note: '', steps: [], done: true })
  w.tasks = [a, b, c]
  move(w, b.id, { place: day, before: a.id })
  assert.deepEqual(
    w.tasks.map((t) => t.title),
    ['One', 'Two', 'Other'],
  )
  assert.equal(w.tasks[0].steps[0].done, true)
  move(w, b.id, { place: day, before: b.id })
  assert.equal(w.tasks[0].id, b.id)
  journalDay(w, '2026-12-31').focus = '0'
  journalDay(w, '2026-12-30').note = 'Prior entry'
  journalDay(w, '2026-12-29')
  assert.deepEqual(recordedDays(w), ['2027-01-03', day, '2026-12-31', '2026-12-30'])
  assert.deepEqual(decode(JSON.stringify(w)), w)
})
test('mobile export is escaped inert HTML limited to a single day and explicit task details', () => {
  const day = '2027-01-01'
  const w = blank(day)
  const t = makeTask(day, '<img src=x>')
  t.note = 'Keep this & that'
  t.steps = [{ id: 'abc', title: '<script>1</script>', kind: 'task', note: '', steps: [], done: false }]
  w.tasks = [t, makeTask('both', 'Hidden matrix'), makeTask('2027-01-02', 'Another day')]
  journalDay(w, day).note = 'Hidden note'
  journalDay(w, day).focus = '8.75'
  const html = mobileDay(w, day)
  assert.match(html, /&lt;img src=x&gt;/)
  assert.match(html, /Keep this &amp; that/)
  assert.match(html, /&lt;script&gt;/)
  assert.doesNotMatch(html, /<script|<img|Hidden|Another day|8\.75|ganttchart/)
})
