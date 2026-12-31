import assert from 'node:assert/strict'
import { test } from 'node:test'
import { move } from '../src/dayPlan.ts'
import { focusPlot, historyMonths, recentWeeks } from '../src/focusHistory.ts'
import { blank, journalDay, makeBlock, makeTask, preserveParentEntry } from '../src/workspace.ts'

const date = '2036-07-01'

test('focus history uses manual time, not task state, task notes, the matrix, or reviews', () => {
  const w = blank(date)
  assert.equal(historyMonths(w).size, 0)
  const parent = makeTask(date, 'Bind a book', 'toggle')
  parent.hours = '0.1'
  preserveParentEntry(parent)
  parent.folded = true
  parent.steps.push({ ...makeBlock('Cut pages'), done: true, hours: '0.2' })
  w.tasks.push(parent, { ...makeTask('urgent', 'Ink'), hours: '9' })
  w.tasks.push({ ...makeTask('2036-08-02', 'Print sample'), note: 'Task note', done: true })
  w.days[date] = { focus: '0.000001', note: 'One copy\nMore to come.' }
  journalDay(w, '2036-08-03').note = ' \n '
  w.daySnapshots.push({
    id: 'old',
    date,
    tasks: [parent],
    stamp: `${date}T12:00:00Z`,
    focus: '6',
    note: 'Old',
  })
  const before = structuredClone(w)
  const months = historyMonths(w)
  assert.deepEqual([...months.keys()], ['2036-07'])
  assert.deepEqual(months.get('2036-07'), [{ date, total: '0.300001' }])
  assert.deepEqual(w, before)
})

test('history includes every month with a note or explicit zero, newest first', () => {
  const w = blank(date)
  journalDay(w, '2036-01-01').focus = '0'
  journalDay(w, '2036-07-06').note = 'Paper delivery'
  journalDay(w, '2036-07-07').focus = '2'
  w.tasks.push({ ...makeTask(date, 'Choose stock'), hours: '0.00' })
  journalDay(w, '2035-10-04').note = 'Sample ready'
  const months = historyMonths(w)
  assert.deepEqual([...months.keys()], ['2036-07', '2036-01', '2035-10'])
  assert.deepEqual(months.get('2036-07'), [
    { date: '2036-07-07', total: '2' },
    { date: '2036-07-06', total: '' },
    { date, total: '0' },
  ])
})

test('plot uses real day spacing and never joins over missing dates or note-only days', () => {
  const w = blank(date)
  const month = '2036-02'
  journalDay(w, `${month}-01`).focus = '0'
  journalDay(w, `${month}-02`).note = 'Picked a cover'
  journalDay(w, `${month}-03`).focus = '0.25'
  journalDay(w, `${month}-28`).focus = '24'
  w.tasks.push({ ...makeTask(`${month}-28`, 'Trim pages'), hours: '1' })
  journalDay(w, `${month}-29`).focus = '1.125'
  const days = historyMonths(w).get(month)!
  const { points, ticks, last } = focusPlot(month, days)
  assert.equal(last, 29)
  assert.deepEqual(
    points.map((point) => point.total),
    ['0', '0.25', '25', '1.125'],
  )
  assert.deepEqual(
    points.map((point) => point.connected),
    [false, false, false, true],
  )
  assert.equal(points[0].x, '0%')
  assert.equal(points[0].y, '100%')
  assert.equal(points[1].x, `${200 / 28}%`)
  assert.equal(points[3].x, '100%')
  assert.ok(ticks.at(-1)!.label >= 25)
  assert.deepEqual(focusPlot(month, [days[3]]).points, [])
  assert.equal(focusPlot(month, [days[4]]).points[0].y, '100%')
})

test('recent weeks cover exactly 30 local days, including the selected day, grouped by Monday', () => {
  const weeks = recentWeeks('2036-01-07')
  assert.deepEqual(
    [...weeks.keys()],
    ['2036-01-07', '2035-12-31', '2035-12-24', '2035-12-17', '2035-12-10', '2035-12-03'],
  )
  assert.deepEqual(weeks.get('2036-01-07'), ['2036-01-07'])
  assert.equal(weeks.get('2035-12-31')![0], '2036-01-06')
  const dates = [...weeks.values()].flat()
  assert.equal(dates.length, 30)
  assert.equal(dates.at(-1), '2035-12-09')
  const leap = [...recentWeeks('2036-03-28').values()].flat()
  assert.equal(new Set(leap).size, 30)
  assert.equal(leap.at(-1), '2036-02-28')
  assert.deepEqual([...recentWeeks('0001-01-02').values()].flat(), ['0001-01-02', '0001-01-01'])
})

test('moving unfinished work keeps the original point and Parallel alone creates no new one', () => {
  const w = blank(date)
  const root = { ...makeTask(date, 'Write'), hours: '2' }
  w.tasks.push(root)
  move(w, root.id, { place: '2036-07-02' })
  const continued = w.tasks.find((t) => t.copiedFrom === root.id)!
  continued.parallel = true
  assert.deepEqual(historyMonths(w).get('2036-07'), [{ date, total: '2' }])
  delete continued.parallel
  continued.hours = '0'
  assert.deepEqual(historyMonths(w).get('2036-07'), [
    { date: '2036-07-02', total: '0' },
    { date, total: '2' },
  ])
})
