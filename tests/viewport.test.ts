import assert from 'node:assert/strict'
import { test } from 'node:test'
import { axisFor, extendMonths, slotKey, template } from '../src/horizons.ts'
import { parseTex, updateBar } from '../src/tex.ts'
import {
  axisScale,
  chartView,
  fullView,
  rowSections,
  visibleHeaders,
  visibleInterval,
} from '../src/viewport.ts'

test('monthly axes fit up to five years at reset, retaining a consistent pitch across extensions', () => {
  const axis = { unit: 'month', start: '2027-01' } as const
  for (const units of [1, 24, 36, 60]) {
    assert.equal(axisScale(axis, units, fullView.zoom), 1)
    assert.equal(axisScale(axis, units, 125), 1.25)
    assert.equal(axisScale(axis, units, 50), 0.5)
  }
  assert.equal(axisScale(axis, 72, 100), 1.2)
  assert.equal(axisScale(axis, 120, 50), 1)
  const { units } = chartView({ first: 1, last: 84 }, axis, { ...fullView, start: 12, end: 12 })
  assert.equal(axisScale(axis, units, fullView.zoom), 1)
  assert.equal(axisScale({ unit: 'day', start: '2027-01' }, 31, 150), 1.5)
  assert.equal(axisScale(null, 120, 100), 1)
})

test('year trims are independent view settings, never an empty or non-calendar horizon', () => {
  const chart = { first: 1, last: 25 }
  const axis = { unit: 'month', start: '2027-08' } as const
  const saved = { start: 12, end: 12, zoom: 150 }
  assert.deepEqual(chartView(chart, axis, saved), {
    viewport: saved,
    bounds: { first: 13, last: 13 },
    units: 1,
  })
  assert.deepEqual(chartView(chart, axis).bounds, chart)
  assert.deepEqual(chartView(chart, null, saved).bounds, chart)
  assert.deepEqual(chartView(chart, { ...axis, unit: 'day' }, saved).bounds, chart)
  for (const start of [-12, 1, 13, 24]) {
    assert.deepEqual(chartView(chart, axis, { ...saved, start }).bounds, chart)
  }
  assert.equal(chartView(chart, axis, { ...saved, zoom: 0 }).viewport.zoom, 25)
  assert.equal(chartView(chart, axis, { ...saved, zoom: 999 }).viewport.zoom, 400)
  assert.deepEqual(chartView(chart, axis).viewport, fullView)
})

test('a partial-year cut clips every header level, retains original slots and leaves source editable', () => {
  const source = template('projects', '2027-08', 37, '2028-09-12', { name: 'Project', start: 8, end: 27 })
  const chart = parseTex(source)
  const original = structuredClone(chart)
  const axis = axisFor('projects', chart)
  const { bounds, units } = chartView(chart, axis, { start: 12, end: 12, zoom: 50 })
  assert.deepEqual([slotKey(axis, bounds.first), slotKey(axis, bounds.last)], ['2028-08', '2029-08'])
  const headers = visibleHeaders(chart, bounds)
  for (const row of headers)
    assert.equal(
      row.reduce((n, cell) => n + cell.span, 0),
      units,
    )
  assert.deepEqual(headers[0], [
    { label: '2028', span: 5 },
    { label: '2029', span: 8 },
  ])
  assert.deepEqual(
    headers[1].map((c) => [c.label, c.span]),
    [
      ['Q3', 2],
      ['Q4', 3],
      ['Q1', 3],
      ['Q2', 3],
      ['Q3', 2],
    ],
  )
  assert.deepEqual(
    headers[2].map((c) => c.label),
    '8 9 10 11 12 1 2 3 4 5 6 7 8'.split(' '),
  )
  assert.deepEqual(visibleHeaders(chart, chart), original.headers)
  assert.deepEqual(chart, original)
  assert.equal(parseTex(updateBar(chart, chart.rows[0][0], { end: 29 })).rows[0][0].end, 29)
  assert.equal(parseTex(extendMonths(chart)).last, 49)
})

test('progress stays on the original interval, including fractional and single-slot intersections', () => {
  const bounds = { first: 13, last: 24 }
  const bar = { start: 8, end: 27, progress: 80 }
  assert.deepEqual(visibleInterval(bar, bounds), { left: 0, width: 1, progress: 11 / 12 })
  assert.equal(visibleInterval({ ...bar, progress: 10 }, bounds)?.progress, 0)
  assert.equal(visibleInterval({ ...bar, progress: 90 }, bounds)?.progress, 1)
  assert.deepEqual(visibleInterval({ start: 24, end: 24, progress: 25 }, bounds), {
    left: 11 / 12,
    width: 1 / 12,
    progress: 0.25,
  })
  assert.deepEqual(visibleInterval({ start: 1, end: 36 }, bounds), { left: 0, width: 1, progress: undefined })
  assert.equal(visibleInterval({ start: 1, end: 12 }, bounds), null)
  assert.equal(visibleInterval({ start: 25, end: 30 }, bounds), null)
})

test('row sections preserve source indices, group order, empty groups and ungrouped rows', () => {
  const groups = [
    { id: 'a', name: 'First', rows: [4, 1], folded: true },
    { id: 'b', name: 'Second', rows: [] },
    { id: 'c', name: 'Third', rows: [2] },
  ]
  assert.deepEqual(
    rowSections(6, groups).map(({ group, rows }) => [group?.id, rows]),
    [
      [undefined, [0, 3, 5]],
      ['a', [4, 1]],
      ['b', []],
      ['c', [2]],
    ],
  )
  assert.deepEqual(
    rowSections(2, groups).map(({ rows }) => rows),
    [[0], [1], [], []],
  )
  assert.deepEqual(
    rowSections(0, groups).map(({ rows }) => rows),
    [[], [], [], []],
  )
  assert.deepEqual(groups[0].rows, [4, 1])
})
