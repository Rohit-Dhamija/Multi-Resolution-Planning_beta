import assert from 'node:assert/strict'
import { test } from 'node:test'
import { slotKey } from '../src/horizons.ts'
import { planExamples } from '../src/planExamples.ts'

test('example groups follow their parent bars across horizons and calendar years', () => {
  const start = '2027-11'
  const vision = planExamples('vision', start)
  const projects = planExamples('projects', start)
  const monthly = planExamples('monthly', start)
  for (const { chart, groups, axis } of [vision, projects, monthly]) {
    assert.equal(axis?.start, start)
    assert.equal(chart.today, undefined)
    assert.deepEqual(chart.warnings, [])
    assert.deepEqual(groups[0].rows, [0, 1, 2])
    assert.deepEqual(groups[1].rows, [3, 4, 5])
    assert.deepEqual(
      groups.map((g) => g.color),
      ['#9c8700', 'violet'],
    )
    assert.equal(chart.rows.length, 6)
  }
  assert.deepEqual(
    vision.groups.map((g) => g.name),
    ['Example Goal (Your Favorite Sport)', 'Example Goal (Get a Job)'],
  )
  for (const i of [0, 1]) {
    assert.equal(projects.groups[i].name, vision.chart.rows[vision.groups[i].rows[0]][0].label)
    const project = projects.groups[i].rows[i === 0 ? 0 : 1]
    assert.equal(monthly.groups[i].name, projects.chart.rows[project][0].label)
  }
  assert.equal(projects.chart.rows[1][0].label, 'Mental Conditioning')
  assert.equal(monthly.groups[0].name, 'Practise the fundamentals')
  assert.equal(slotKey(vision.axis, vision.chart.last), '2029-10')
  assert.equal(slotKey(projects.axis, projects.chart.last), '2028-04')
  assert.deepEqual(vision.chart.rules, [])
  assert.deepEqual(monthly.chart.rules, [])
  assert.deepEqual(
    projects.chart.rules.map((r) => [r.label, slotKey(projects.axis, r.slot)]),
    [['First match', '2028-01']],
  )
})

test('both example schedules end on the last real day, including leap years', () => {
  for (const [month, last] of [
    ['2027-02', 28],
    ['2028-02', 29],
    ['2027-04', 30],
    ['2027-12', 31],
  ] as const) {
    const { chart, axis } = planExamples('monthly', month)
    assert.equal(axis?.unit, 'day')
    assert.equal(chart.last, last)
    assert.deepEqual(
      chart.rows.map(([bar]) => [bar.start, bar.end]),
      [
        [1, 3],
        [4, 24],
        [25, last],
        [1, 3],
        [4, 21],
        [22, last],
      ],
    )
  }
})
