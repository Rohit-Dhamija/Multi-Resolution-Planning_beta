import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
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
  makePlan,
  makeTask,
  placeTask,
  recordedDays,
  snapshotOf,
  workingSource,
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
    { ...w, version: 4 },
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
test('task moves preserve identity, attached steps, order and unrelated days', () => {
  const day = '2027-01-02'
  const w = blank(day)
  const a = makeTask(day, 'Two'),
    b = makeTask('both', 'One'),
    c = makeTask('2027-01-03', 'Other')
  b.steps.push({ id: 'abc', title: 'Subtask', kind: 'task', note: '', steps: [], done: true })
  w.tasks = [a, b, c]
  placeTask(w.tasks, b.id, day, a.id)
  assert.deepEqual(
    w.tasks.map((t) => t.title),
    ['One', 'Two', 'Other'],
  )
  assert.equal(w.tasks[0].steps[0].done, true)
  placeTask(w.tasks, b.id, day, b.id)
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
