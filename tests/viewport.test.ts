import assert from 'node:assert/strict'
import { test } from 'node:test'
import { addGuidedEntry } from '../src/guidedEntry.ts'
import { axisFor, extendMonths, slotKey, template } from '../src/horizons.ts'
import { parseTex, updateBar } from '../src/tex.ts'
import { blank, decode, makePlan, snapshotOf } from '../src/workspace.ts'
import {
  axisScale,
  chartView,
  fullView,
  guideBoundary,
  revealInterval,
  revealLastYear,
  rowSections,
  timelineSections,
  visibleHeaders,
  visibleInterval,
} from '../src/viewport.ts'

test('Today starts its first visible day or month; milestones remain at authored ends', () => {
  for (const first of [1, 13]) {
    assert.equal(guideBoundary({ slot: first, today: true }, first), 0)
    assert.equal(guideBoundary({ slot: first }, first), 1)
    assert.equal(guideBoundary({ slot: first + 1, today: true }, first), 1)
    assert.equal(guideBoundary({ slot: first + 11 }, first), 12)
  }
})

test('only new managed month calendars start trimmed; full sources, imports and saved views survive', () => {
  const today = '2027-01-01'
  const w = blank(today)
  const [vision, projects, monthly] = w.plans
  for (const [plan, length, visible] of [
    [vision, 60, 36],
    [projects, 24, 12],
  ] as const) {
    const chart = parseTex(plan.source)
    const axis = axisFor(plan.layer, chart)
    assert.equal(chart.last, length)
    assert.deepEqual(chartView(chart, axis, plan.viewport).bounds, { first: 1, last: visible })
    assert.equal(parseTex(snapshotOf(plan, '', today, today).source).last, length)
    assert.equal(makePlan(plan.layer, 'Imported', plan.source).viewport, undefined)
  }
  assert.equal(monthly.viewport, undefined)
  delete vision.viewport
  projects.viewport = { start: 12, end: 0, zoom: 150 }
  assert.deepEqual(decode(JSON.stringify(w)), w)
})

test('reveal years one at a time or just enough to include the new interval or milestone', () => {
  const chart = { first: 1, last: 72 }
  const view = { start: 24, end: 24, zoom: 175 }
  const next = revealLastYear(view)!
  assert.deepEqual(next, { ...view, end: 12 })
  const last = revealLastYear(next)!
  assert.deepEqual(last, { ...view, end: 0 })
  assert.equal(revealLastYear(last), undefined)
  assert.deepEqual(revealInterval(view, chart, 25, 48), view)
  assert.deepEqual(revealInterval(view, chart, 49), next)
  assert.deepEqual(revealInterval(view, chart, 13, 36), { ...view, start: 12 })
  assert.deepEqual(revealInterval(view, chart, 12, 61), { ...fullView, zoom: 175 })
  assert.deepEqual(view, { start: 24, end: 24, zoom: 175 })
})

test('guided additions expose clipped ends and extended dates without resetting unrelated trims or zoom', () => {
  const today = '2027-01-01'
  const w = blank(today)
  const plan = w.plans[0]
  plan.viewport = { start: 12, end: 24, zoom: 125 }
  const add = (start: string, end: string) =>
    addGuidedEntry(w, 'vision', { name: 'Practice', start, end }, today)
  add('2028-01', '2029-12')
  assert.deepEqual(plan.viewport, { start: 12, end: 24, zoom: 125 })
  add('2029-12', '2030-01')
  assert.deepEqual(plan.viewport, { start: 12, end: 12, zoom: 125 })
  add('2032-01', '2032-02')
  assert.deepEqual(plan.viewport, { start: 12, end: 0, zoom: 125 })
  assert.equal(parseTex(plan.source).last, 62)
  add('2027-12', '2027-12')
  assert.deepEqual(plan.viewport, { start: 0, end: 0, zoom: 125 })
})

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
  assert.deepEqual(visibleHeaders(chart, chart, null), original.headers)
  assert.deepEqual(visibleHeaders(chart, bounds, axis), headers.slice(0, 2))
  assert.deepEqual(visibleHeaders(chart, chart, axis), original.headers.slice(0, 2))
  const monthly = parseTex(template('monthly', '2028-02', 0, '2028-02-01'))
  const days = visibleHeaders(monthly, monthly, axisFor('monthly', monthly))
  assert.deepEqual(days, monthly.headers)
  assert.equal(days[1].length, 29)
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

test('trimming preserves identity and blocks swaps with hidden neighbors, including within groups', () => {
  const chart = parseTex(String.raw`\begin{ganttchart}{1}{36}
    \ganttbar{Crossing}{1}{36} \\
    \ganttbar{Old}{1}{12} \\
    \ganttbar{Left}{12}{13} \\
    \ganttbar{Right}{24}{25} \\
    \ganttbar{Later}{25}{36} \\
    \ganttbar{Read}{2}{5} \ganttbar{Write}{20}{22} \\
    \ganttbar{Future}{28}{36} \\
    \ganttbar{Review}{15}{19}
    \end{ganttchart}`)
  const groups = [
    { id: 'a', name: 'Current', rows: [3, 4, 2, 0] },
    { id: 'b', name: 'Previous', rows: [1] },
    { id: 'c', name: 'New', rows: [] },
  ]
  const original = structuredClone(groups)
  const visible = timelineSections(chart, { first: 13, last: 24 }, groups)
  assert.deepEqual(
    visible.map((s) => s.group?.id),
    [undefined, 'a', 'c'],
  )
  assert.deepEqual(
    visible.map((s) => s.rows.map((r) => r.index)),
    [[5, 7], [3, 2, 0], []],
  )
  assert.ok(visible[1].last && visible[2].first)
  assert.ok(visible[0].rows[0].last && visible[0].rows[1].first)
  assert.ok(visible[1].rows[0].last && visible[1].rows[1].first)
  assert.ok(!visible[1].rows[1].last && !visible[1].rows[2].first)
  const mixed = visible[0].rows[0]
  assert.equal(mixed.bars.length, 1)
  assert.equal(mixed.bars[0], chart.rows[5][1])
  const edited = parseTex(updateBar(chart, mixed.bars[0], { end: 23 }))
  assert.deepEqual(
    edited.rows[5].map((bar) => bar.end),
    [5, 23],
  )
  const full = timelineSections(chart, chart, groups)
  assert.deepEqual(
    full.map((s) => s.rows.map((r) => r.index)),
    [[5, 6, 7], [3, 4, 2, 0], [1], []],
  )
  assert.ok(!full[1].last && !full[3].first)
  assert.deepEqual(groups, original)
})
