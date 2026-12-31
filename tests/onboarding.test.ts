import assert from 'node:assert/strict'
import { test } from 'node:test'
import { monthOf, planningDate, shiftDay } from '../src/calendar.ts'
import {
  addGuidedEntry,
  dateError,
  defaultThrough,
  ensureMonth,
  setupEntries,
  workingMonth,
} from '../src/guidedEntry.ts'
import { axisFor, layers, slotKey } from '../src/horizons.ts'
import { parseTex } from '../src/tex.ts'
import { blank, decode, workingSource, type Plan } from '../src/workspace.ts'

test('setup starts all four questions together with inclusive three-year, six-month, month and day ends', () => {
  assert.equal(defaultThrough('vision', '2027-01'), '2029-12')
  assert.equal(defaultThrough('projects', '2027-01'), '2027-06')
  assert.deepEqual(setupEntries('2027-12-17'), {
    vision: { name: '', start: '2027-12', end: '2030-11' },
    projects: { name: '', start: '2027-12', end: '2028-05' },
    monthly: { name: '', start: '2027-12-17', end: '2028-01-16' },
    daily: { name: '', start: '2027-12-17', end: '2027-12-17' },
  })
})

test('a rolling month ends before the matching day or at the shorter month end; daily stays put', () => {
  for (const [start, through] of [
    ['2027-01-01', '2027-01-31'],
    ['2027-01-17', '2027-02-16'],
    ['2027-01-31', '2027-02-28'],
    ['2028-01-31', '2028-02-29'],
    ['2028-02-01', '2028-02-29'],
    ['2028-02-29', '2028-03-28'],
    ['2028-12-31', '2029-01-30'],
  ]) {
    assert.equal(defaultThrough('monthly', start), through, start)
    assert.equal(defaultThrough('daily', start), start)
  }
})

test('missing or impossible dates never generate a through date or pass setup validation', () => {
  const entries = setupEntries('2027-01-01')
  for (const [page, start] of [
    ['vision', ''],
    ['projects', '2027-13'],
    ['monthly', '2027-02-29'],
    ['daily', '2028-04-31'],
  ] as const) {
    assert.equal(defaultThrough(page, start), '')
    assert.match(dateError(page, { ...entries[page], start }) ?? '', /valid/)
  }
  assert.match(dateError('monthly', { ...entries.monthly, end: '2027-02-30' }) ?? '', /valid/)
})

// Read back the actual bar and calendar headings, not just the guide's requested dates.
function sourceSlots(plan: Plan, name: string) {
  const chart = parseTex(plan.source)
  const axis = axisFor(plan.layer, chart)
  assert.ok(axis)
  const bars = chart.rows.flat()
  assert.equal(bars.length, 1)
  const [{ label, start, end }] = bars
  assert.equal(label, name)
  return Array.from({ length: end - start + 1 }, (_, i) => slotKey(axis, start + i))
}

test('a December project uses six slots inside the existing 24-month chart', () => {
  const today = '2027-12-17'
  const w = blank(today)
  const original = w.plans.find((p) => p.layer === 'projects')
  const entry = { ...setupEntries(today).projects, name: 'Build a shelf' }
  const plan = addGuidedEntry(w, 'projects', entry, today)
  assert.equal(plan, original)
  assert.equal(parseTex(plan.source).last, 24)
  assert.deepEqual(sourceSlots(plan, entry.name), [
    '2027-12',
    '2028-01',
    '2028-02',
    '2028-03',
    '2028-04',
    '2028-05',
  ])
})

test('adjacent monthly pages cover each requested day exactly once across New Year and leap February', () => {
  for (const [today, nextMonth, count] of [
    ['2027-12-17', '2028-01', 31],
    ['2028-01-31', '2028-02', 30],
    ['2028-02-17', '2028-03', 29],
  ] as const) {
    const w = blank(today)
    const first = workingMonth(w, monthOf(today))
    const entry = { ...setupEntries(today).monthly, name: 'Practice' }
    const saved = addGuidedEntry(w, 'monthly', entry, today)
    assert.equal(saved, first)
    const next = workingMonth(w, nextMonth)
    assert.ok(next)
    assert.equal(w.plans.filter((p) => p.layer === 'monthly').length, 2)
    assert.deepEqual(
      [...sourceSlots(saved, entry.name), ...sourceSlots(next, entry.name)],
      Array.from({ length: count }, (_, i) => shiftDay(today, i)),
    )
  }
})

test('explicit shorter through dates are saved without extending bars or creating an unused page', () => {
  const today = '2027-01-17'
  const w = blank(today)
  const entries = setupEntries(today)
  for (const [layer, end, expected] of [
    ['vision', '2027-02', ['2027-01', '2027-02']],
    ['projects', '2027-01', ['2027-01']],
    ['monthly', '2027-01-18', [today, '2027-01-18']],
  ] as const) {
    const entry = { ...entries[layer], name: layer, end, editedEnd: true }
    assert.deepEqual(sourceSlots(addGuidedEntry(w, layer, entry, today), entry.name), expected)
  }
  assert.equal(workingMonth(w, '2027-02'), undefined)
})

test('vision groups are optional, reusable and independent of a suggested project group', () => {
  const now = '2027-01-17'
  const w = blank(now)
  const { vision, projects } = setupEntries(now)
  const plan = addGuidedEntry(w, 'vision', { ...vision, name: 'Build a social life' }, now, {
    name: 'Personal',
    color: 'rose',
    custom: true,
  })
  const group = plan.groups![0]
  assert.equal(group.color, 'rose')
  const project = addGuidedEntry(w, 'projects', { ...projects, name: 'Make one new friend' }, now)
  assert.equal(project.groups![0].name, 'Build a social life')
  addGuidedEntry(w, 'vision', { ...vision, name: 'Visit family' }, now, group.id)
  addGuidedEntry(w, 'vision', { ...vision, name: 'Learn to paint' }, now, '')
  assert.deepEqual(group.rows, [0, 1])
  assert.equal(parseTex(plan.source).rows.length, 3)
  assert.deepEqual(decode(JSON.stringify(w)), w)
  const before = structuredClone(w)
  assert.throws(
    () =>
      addGuidedEntry(w, 'vision', { ...vision, name: 'Exercise' }, now, { name: 'Personal', color: 'amber' }),
    /existing group/,
  )
  assert.deepEqual(w, before)
})

test('a monthly range cannot skip an intervening calendar page', () => {
  const today = '2027-01-31'
  const w = blank(today)
  const entry = { name: 'Practice', start: today, end: '2027-03-01' }
  const before = structuredClone(w)
  assert.throws(() => addGuidedEntry(w, 'monthly', entry, today), /this month or the next/)
  assert.deepEqual(w, before)
})

test('a draft on the second page prevents any change to either page', () => {
  const today = '2027-01-17'
  const w = blank(today)
  ensureMonth(w, '2027-02', today).draft = 'Unapplied changes'
  const before = structuredClone(w)
  const entry = { ...setupEntries(today).monthly, name: 'Practice' }
  assert.throws(() => addGuidedEntry(w, 'monthly', entry, today), /draft/)
  assert.deepEqual(w, before)
})

test('before 2027 setup starts in January without inventing a January TODAY marker', () => {
  const today = '2026-12-30'
  const w = blank(today)
  const entries = setupEntries(planningDate(today))
  assert.equal(entries.daily.start, '2027-01-01')
  for (const layer of layers) {
    const plan = addGuidedEntry(w, layer, { ...entries[layer], name: layer }, today)
    assert.equal(sourceSlots(plan, layer)[0], layer === 'monthly' ? '2027-01-01' : '2027-01')
    assert.equal(parseTex(plan.source).today, undefined)
    assert.equal(parseTex(workingSource(plan, '2027-01-01')).today, 1)
  }
})

test('backups preserve optional note colors and reject unknown colors on days and snapshots', () => {
  const date = '2027-01-17'
  const w = blank(date)
  w.days[date] = { note: 'Plain', focus: '' }
  w.days['2027-01-18'] = { note: 'Colored', focus: '', noteColor: 'amber' }
  const saved = { ...w.days[date], id: 'saved', date, tasks: [], stamp: '2027-01-17T15:00:00.000Z' }
  w.daySnapshots.push(saved)
  assert.deepEqual(decode(JSON.stringify(w)), w)
  for (const invalid of [
    { ...w, days: { [date]: { ...w.days[date], noteColor: 'unknown' } } },
    { ...w, daySnapshots: [{ ...saved, noteColor: 'unknown' }] },
  ])
    assert.throws(() => decode(JSON.stringify(invalid)), /noteColor/)
})
