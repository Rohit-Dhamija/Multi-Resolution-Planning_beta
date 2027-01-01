import { test } from 'node:test'
import assert from 'node:assert/strict'
import { blank, decode, makePlan, makeTask, snapshotOf, workingSource } from '../src/workspace.ts'
import { addDayEntry, addGuidedEntry, ensureMonth } from '../src/guidedEntry.ts'
import { beginDay, dayFocus, freshDay, planNextDay } from '../src/dayPlan.ts'
import {
  assignRow,
  defaultProjectGroup,
  groupActivity,
  activitySuggestions,
  suggestedGroup,
  withPendingActivity,
  putGroup,
  reconcileRows,
  removeRowIndex,
  reorderGroup,
  reorderRow,
} from '../src/groups.ts'
import { addBar, parseTex, removeBar } from '../src/tex.ts'
import { advance, clockText, playPause, ready, remaining } from '../src/pomodoro.ts'

const today = '2027-01-17'

test('guided entries use a single working calendar per horizon and preserve older activities', () => {
  const w = blank(today)
  const plan = w.plans[0]
  for (const [name, end] of [
    ['Develop a skill', '2027-02'],
    ['Apply for a job', '2035-01'],
  ]) {
    assert.equal(addGuidedEntry(w, 'vision', { name, start: '2027-01', end }, today).id, plan.id)
  }
  assert.equal(w.plans.length, 3)
  assert.equal(parseTex(plan.source).last, 97)
  assert.deepEqual(
    parseTex(plan.source).rows.map((row) => row[0].label),
    ['Develop a skill', 'Apply for a job'],
  )
  const january = ensureMonth(w, '2027-01', today)
  const february = ensureMonth(w, '2028-02', today)
  assert.equal(ensureMonth(w, '2028-02', today).id, february.id)
  assert.notEqual(january.id, february.id)
  assert.equal(w.plans.length, 4)
  assert.equal(parseTex(february.source).last, 29)
  plan.draft = 'Still editing'
  const before = structuredClone(w)
  assert.throws(
    () => addGuidedEntry(w, 'vision', { name: 'Test', start: '2027-01', end: '2027-01' }, today),
    /draft/,
  )
  assert.deepEqual(w, before)
})

test('project group suggestions come from applied, named vision activities, not drafts or snapshots', () => {
  const w = blank(today)
  const add = (name: string) => addGuidedEntry(w, 'vision', { name, start: '2027-01', end: '2029-12' }, today)
  const first = add('Career & skills')
  add('Career & skills')
  first.source = addBar(parseTex(first.source), '', 1, 2)
  const draft = addBar(parseTex(first.source), 'Only a draft', 1, 1)
  w.snapshots.push(snapshotOf({ ...first, source: draft }, '', today))
  first.draft = draft
  const saved = activitySuggestions(w.plans, 'vision')
  assert.deepEqual(saved, [{ name: 'Career & skills' }])
  const pending = withPendingActivity(saved, 'New direction', [], '')
  assert.deepEqual(pending, [{ name: 'New direction' }, ...saved])
  assert.deepEqual(withPendingActivity(saved, '  Career & Skills ', [], ''), [{ name: 'Career & Skills' }])
  const entry = { name: 'Training', start: '2027-02', end: '2027-05' }
  const project = addGuidedEntry(w, 'projects', entry, today)
  addGuidedEntry(w, 'projects', { ...entry, name: 'Practice' }, today)
  assert.equal(project.groups!.length, 1)
  assert.equal(project.groups![0].name, 'Career & skills')
  assert.equal(project.groups![0].color, 'blue')
  assert.deepEqual(project.groups![0].rows, [0, 1])
  addGuidedEntry(w, 'projects', { ...entry, name: 'Independent' }, today, '')
  assert.deepEqual(project.groups![0].rows, [0, 1])
  const month = addGuidedEntry(w, 'monthly', { name: 'Course', start: today, end: today }, today)
  assert.equal(month.groups, undefined)
  assert.equal(first.groups, undefined)
  assert.equal(defaultProjectGroup(project.groups!, pending), '')
  assert.deepEqual(defaultProjectGroup(project.groups!, pending, true), {
    name: 'New direction',
    color: 'amber',
  })
})

test('matching objectives under different goals retain their source colors, never a live link', () => {
  const w = blank(today)
  const entry = { name: 'Practice', start: '2027-01', end: '2027-04' }
  const plan = addGuidedEntry(w, 'vision', entry, today, { name: 'Music', color: 'rose' })
  addGuidedEntry(w, 'vision', entry, today, { name: 'Sport', color: 'violet' })
  const options = activitySuggestions(w.plans, 'vision')
  assert.deepEqual(
    options.map((o) => o.parent),
    ['Music', 'Sport'],
  )
  const project = addGuidedEntry(
    w,
    'projects',
    { ...entry, name: 'Routine' },
    today,
    suggestedGroup([], options[1]),
  )
  plan.groups![1].color = 'blue'
  const group = project.groups![0]
  assert.equal(group.name, 'Practice')
  assert.equal(group.color, 'violet')
  assert.equal(suggestedGroup(project.groups!, options[0]), group.id)
  const [suggestion] = activitySuggestions(w.plans, 'projects')
  const monthly = { name: 'Warm up', start: '2027-01-30', end: '2027-02-04' }
  const february = ensureMonth(w, '2027-02', today)
  const existing = putGroup(february, undefined, 'Routine', [], 'amber')
  const choice = suggestedGroup([], suggestion)
  const jan = addGuidedEntry(w, 'monthly', monthly, today, choice)
  assert.equal(jan.groups![0].color, 'violet')
  assert.notEqual(jan.groups![0].id, existing.id)
  assert.deepEqual(february.groups, [{ ...existing, rows: [0], folded: false }])
  assert.equal(february.groups![0].color, 'amber')
  addGuidedEntry(w, 'monthly', monthly, today, jan.groups![0].id)
  assert.deepEqual(jan.groups![0].rows, [0, 1])
  assert.deepEqual(february.groups![0].rows, [0, 1])
  february.draft = 'still editing'
  const original = structuredClone(w)
  assert.throws(() => addGuidedEntry(w, 'monthly', monthly, today, jan.groups![0].id), /draft/)
  assert.deepEqual(w, original)
})

test('new project groups preserve existing members and keep colors through reorder, backup and snapshots', () => {
  const w = blank(today)
  const p = w.plans[1]
  for (const n of ['A', 'B', 'C']) p.source = addBar(parseTex(p.source), n, 1, 2)
  groupActivity(p, 0, { name: 'Study', color: 'violet', custom: true })
  const first = p.groups![0]
  groupActivity(p, 1, first.id)
  assert.throws(() => groupActivity(p, 2, { name: ' STUDY ', color: 'rose' }), /existing group/)
  assert.throws(() => groupActivity(p, 2, { name: ' ', color: 'blue' }), /group name/)
  groupActivity(p, 2, { name: 'Health', color: 'amber' })
  const frozen = snapshotOf(p, '', today)
  w.snapshots.push(frozen)
  reorderGroup(p.groups!, first.id, 1)
  assert.equal(p.groups![1].color, 'violet')
  putGroup(p, first.id, 'New name', [0, 1], 'rose')
  assert.deepEqual(first.rows, [0, 1])
  assert.equal(first.color, 'rose')
  assert.equal(frozen.groups![0].color, 'violet')
  assert.deepEqual(w, decode(JSON.stringify(w)))
  delete first.color
  assert.deepEqual(w, decode(JSON.stringify(w)))
  assert.throws(() => decode(JSON.stringify(w).replace('"amber"', '"unknown-color"')), /color/)
})

test('group order, folded rows, duplicate titles, removal and recovery preserve activity identity', () => {
  const w = blank(today)
  const plan = w.plans[0]
  for (const start of [1, 2, 3, 4]) plan.source = addBar(parseTex(plan.source), 'Practice', start, start)
  const a = putGroup(plan, undefined, 'Speaking', [0, 2])
  const b = putGroup(plan, undefined, 'Writing', [1, 3])
  a.folded = true
  const groups = plan.groups!
  reorderGroup(groups, b.id, -1)
  assert.deepEqual(
    groups.map((g) => g.name),
    ['Writing', 'Speaking'],
  )
  const before = snapshotOf(plan, '', today, today)
  w.snapshots.push(before)
  plan.source = reorderRow(parseTex(plan.source), groups, 0, 1)
  assert.deepEqual(
    parseTex(plan.source).rows.map((row) => row[0].start),
    [3, 2, 1, 4],
  )
  assignRow(groups, 1, a.id)
  assert.deepEqual(a.rows, [0, 2, 1])
  assert.deepEqual(b.rows, [3])
  assert.equal(a.folded, false)
  const chart = parseTex(plan.source)
  plan.source = removeBar(chart, chart.rows[0][0])
  removeRowIndex(groups, 0, true)
  assert.deepEqual(
    groups.map((g) => g.rows),
    [[2], [1, 0]],
  )
  assert.deepEqual(
    before.groups?.map((g) => g.rows),
    [
      [1, 3],
      [0, 2],
    ],
  )
  assert.equal(parseTex(before.source).rows.length, 4)
  assert.deepEqual(decode(JSON.stringify(w)), w)
  b.rows.push(1)
  assert.throws(() => decode(JSON.stringify(w)), /group/)
})

test('source insertions and deletions keep the right group attached to surviving rows', () => {
  const w = blank(today)
  const plan = w.plans[0]
  for (const name of ['Workshop', 'Interview', 'Rehearsal'])
    plan.source = addBar(parseTex(plan.source), name, 1, 2)
  const before = parseTex(plan.source)
  const a = putGroup(plan, undefined, 'Career', [1])
  const b = putGroup(plan, undefined, 'Personal', [0, 2])
  const after = parseTex(addBar(parseTex(removeBar(before, before.rows[0][0])), 'New row', 3, 5))
  reconcileRows(plan.groups!, before, after)
  assert.deepEqual(a.rows, [0])
  assert.deepEqual(b.rows, [1])
  assert.equal(after.rows[a.rows[0]][0].label, 'Interview')
})

test('deleting one of two visually identical named LaTeX activities keeps the surviving membership', () => {
  const w = blank(today),
    plan = w.plans[0]
  plan.source = plan.source.replace(
    '% Plan',
    String.raw`\ganttbar[name=alpha]{Same}{2}{4} \\ \ganttbar[name=beta]{Same}{2}{4}`,
  )
  const old = parseTex(plan.source)
  const a = putGroup(plan, undefined, 'First', [0]),
    b = putGroup(plan, undefined, 'Second', [1])
  const after = parseTex(removeBar(old, old.rows[0][0]))
  reconcileRows(plan.groups!, old, after)
  assert.deepEqual(a.rows, [])
  assert.deepEqual(b.rows, [0])
})

test('editing the caption does not strand or duplicate a monthly calendar', () => {
  const w = blank(today)
  const feb = ensureMonth(w, '2027-02', today)
  feb.source = feb.source.replace('February 2027', 'Sprint')
  const after = decode(JSON.stringify(w))
  assert.equal(ensureMonth(after, '2027-02', today).id, feb.id)
  assert.equal(parseTex(workingSource(feb, '2027-02-19')).today, 19)
  assert.equal(after.plans.length, 4)
})

test('automatic calendar position uses the clock, while saved copies and historical imports stay frozen', () => {
  const w = blank(today)
  const plan = w.plans[2]
  plan.viewport = { zoom: 155, start: 0, end: 0 }
  const snap = snapshotOf(plan, '', '2027-01-11', today)
  assert.equal(snap.date, '2027-01-11')
  assert.equal(parseTex(snap.source).today, 17)
  assert.ok(!('viewport' in snap))
  assert.equal(parseTex(workingSource(plan, '2027-01-25')).today, 25)
  assert.equal(parseTex(workingSource(plan, '2027-02-01')).today, undefined)
  const v2 = {
    version: 2,
    welcome: false,
    days: {},
    tasks: [],
    snapshots: [],
    reviews: [],
    plans: w.plans.map(({ id, name, layer, source }) => ({ id, name, layer, source })),
  }
  const restored = decode(JSON.stringify(v2))
  assert.equal(restored.version, 4)
  assert.equal(restored.theme, 'light')
  assert.deepEqual(restored.daySnapshots, [])
  const original = restored.plans[2]
  assert.equal(workingSource(original, '2027-01-25'), snap.source)
  restored.plans.unshift(makePlan('monthly', 'Snapshot copy', snap.source))
  assert.equal(ensureMonth(restored, '2027-01', today).id, original.id)
  assert.deepEqual(restored.reviews, [])
})

test('meal headings appear once on scheduled days, even if tomorrow is already populated', () => {
  const w = blank(today)
  const next = '2027-01-18'
  assert.ok(freshDay(w, today))
  assert.equal(w.tasks.length, 0)
  addDayEntry(w, makeTask(today, 'Read'))
  addDayEntry(w, makeTask(today, 'Write'))
  addDayEntry(w, makeTask(next, 'Booked'))
  assert.equal(beginDay(w, today), undefined)
  assert.equal(planNextDay(w, today).added, 2)
  assert.equal(planNextDay(w, today).added, 0)
  assert.deepEqual(
    w.tasks.filter((t) => t.place === next).map((t) => t.title),
    ['Booked', 'Read', 'Write', 'Lunch', 'Dinner'],
  )
  assert.equal(dayFocus(w, next).total, '')
  assert.deepEqual(w, decode(JSON.stringify(w)))
})

test('Pomodoro handles pause, clock jumps, skipped phases and the fourth break without tracking hours', () => {
  const start = playPause(ready(), 0)
  assert.equal(clockText(remaining(start, 0)), '25:00')
  const paused = playPause(start, 61000)
  assert.equal(clockText(remaining(paused, 8000000)), '23:59')
  const resumed = playPause(paused, 9000000)
  assert.equal(remaining(resumed, 99999999), 0)
  assert.equal(advance(resumed, false).completed, 0)
  let session = ready()
  for (let i = 1; i <= 4; i++) {
    const rest = advance(session, true)
    assert.equal(clockText(rest.remaining), i === 4 ? '15:00' : '05:00')
    assert.equal(rest.endAt, undefined)
    session = advance(rest, true)
  }
  assert.deepEqual(session, ready())
})
