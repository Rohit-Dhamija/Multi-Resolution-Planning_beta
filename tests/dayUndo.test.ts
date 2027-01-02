import assert from 'node:assert/strict'
import { test } from 'node:test'
import { beginDay, insert, move, planNextDay, remove } from '../src/dayPlan.ts'
import { DayUndo } from '../src/dayUndo.ts'
import { blank, journalDay, makeBlock, makeTask, snapshotOf, type Workspace } from '../src/workspace.ts'

const date = '2027-01-01'
const tomorrow = '2027-01-02'

// Mirror App.edit's immutable writes without a renderer or saved profile.
function fixture(initial = blank(date)) {
  const history = new DayUndo()
  let data = initial
  return {
    history,
    get data() {
      return data
    },
    edit(action: (w: Workspace) => void, day = date) {
      const next = structuredClone(data)
      action(next)
      const entry = history.record(data, next, day)
      data = next
      return entry
    },
    undo(entry = history.current) {
      assert.ok(entry)
      const next = structuredClone(data)
      const restored = history.restore(next, entry)
      if (restored) data = next
      return restored
    },
    redo() {
      const next = structuredClone(data)
      const restored = history.redo(next)
      if (restored) data = next
      return restored
    },
  }
}

test('one 20-step stack for day and matrix edits, excluding unrelated changes', () => {
  const app = fixture()
  for (let i = 0; i < 21; i++)
    app.edit((w) => w.tasks.push(makeTask(i % 2 ? date : 'important', `Task ${i}`)))
  app.edit((w) => {
    w.theme = 'dark'
    w.version = 5
    w.reviews[0].note = 'check later'
    w.snapshots.push(snapshotOf(w.plans[0], 'kept', date, date))
    w.daySnapshots.push({
      id: 'frozen',
      stamp: new Date().toISOString(),
      date,
      note: 'kept',
      tasks: w.tasks.filter((task) => task.place === date),
      focus: '',
    })
  })
  const latest = app.data
  const expected = structuredClone(latest)
  expected.tasks.length = 1
  for (let i = 0; i < 20; i++) assert.ok(app.undo())
  assert.equal(app.history.current, undefined)
  assert.deepEqual(app.data, expected)
  for (let i = 0; i < 20; i++) assert.ok(app.redo())
  assert.equal(app.redo(), false)
  assert.deepEqual(app.data, latest)
})

test('typing and native undo coalesce per focus; initial journal and meal creation are atomic', () => {
  const app = fixture()
  const empty = app.data
  app.history.beginTyping(app.data)
  for (const text of ['a', 'ab', 'abc', 'ab'])
    app.edit((w) => {
      beginDay(w, date)
      const day = journalDay(w, date)
      day.note = text
      day.noteColor = 'red'
    })
  app.history.endTyping()
  const first = app.data
  app.history.beginTyping(app.data)
  app.edit((w) => (w.days[date].note = 'another note'))
  app.history.endTyping()
  app.edit((w) => (w.days[date].noteColor = 'blue'))
  const latest = app.data
  assert.ok(app.undo())
  assert.equal(app.data.days[date].note, 'another note')
  assert.ok(app.undo())
  assert.deepEqual(app.data, first)
  assert.ok(app.undo())
  assert.deepEqual(app.data, empty)
  assert.equal(app.history.current, undefined)
  assert.ok(app.redo())
  assert.deepEqual(app.data, first)
  assert.ok(app.redo())
  assert.equal(app.data.days[date].note, 'another note')
  assert.ok(app.redo())
  assert.deepEqual(app.data, latest)
  assert.equal(app.history.canRedo, false)
})

test('task hours, focus hours, completion, and nested edits each undo as a single action', () => {
  const initial = blank(date)
  const task = makeTask(date, 'Draft')
  initial.tasks.push(task)
  const app = fixture(initial)
  app.history.beginTyping(app.data)
  for (const value of ['1', '1.', '1.5']) app.edit((w) => (w.tasks[0].hours = value))
  app.history.endTyping()
  const logged = app.data
  app.edit((w) => insert(w, makeBlock('Revise'), { place: date, parent: task.id }))
  const nested = app.data
  app.edit((w) => (w.tasks[0].steps[1].done = true))
  const done = app.data
  app.history.beginTyping(app.data)
  for (const value of ['2', '2.', '2']) app.edit((w) => (journalDay(w, date).focus = value))
  app.history.endTyping()
  for (const expected of [done, nested, logged, initial]) {
    assert.ok(app.undo())
    assert.deepEqual(app.data, expected)
  }
})

test('a reverted typing session or no-op edit does not consume a keyboard step', () => {
  const w = blank(date)
  journalDay(w, date).note = 'start'
  const app = fixture(w)
  const added = app.edit((w) => w.tasks.push(makeTask('urgent', 'Short task')))
  app.history.beginTyping(app.data)
  for (const text of ['replace', 'start']) app.edit((w) => (w.days[date].note = text))
  app.history.endTyping()
  app.edit(() => {})
  assert.equal(app.history.current, added)
})

test('redo survives unrelated changes and reverted typing, but a new edit branches history', () => {
  const w = blank(date)
  journalDay(w, date).note = 'start'
  const app = fixture(w)
  app.edit((w) => w.tasks.push(makeTask('urgent', 'Quick call')))
  const tasks = app.data.tasks
  assert.ok(app.undo())
  app.edit((w) => (w.theme = 'dark'))
  app.history.beginTyping(app.data)
  app.edit((w) => (w.days[date].note = 'temporary'))
  assert.equal(app.history.canRedo, false)
  app.edit((w) => (w.days[date].note = 'start'))
  app.history.endTyping()
  assert.ok(app.history.canRedo)
  assert.ok(app.redo())
  assert.deepEqual(app.data.tasks, tasks)
  assert.equal(app.data.theme, 'dark')
  assert.ok(app.undo())
  app.history.beginTyping(app.data)
  app.edit((w) => (w.days[date].note = 'new branch'))
  app.history.endTyping()
  assert.equal(app.redo(), false)
  assert.ok(app.undo())
  app.edit((w) => w.tasks.push(makeTask('both', 'Replacement')))
  assert.equal(app.redo(), false)
  assert.equal(app.data.days[date].note, 'start')
})

test('a move toast and keyboard consume the same edit, retaining notes and exact outlined order', () => {
  const w = blank(date)
  const logged = { ...makeTask(date, 'Draft'), hours: '2.5' }
  w.tasks.push(makeTask('important', 'Errand'), makeTask(tomorrow, 'Later'), logged, makeTask(date, 'Read'))
  const app = fixture(w)
  const moved = app.edit((w) => move(w, logged.id, { place: 'important' }))
  assert.ok(moved)
  assert.ok(app.data.tasks.some((item) => item.moved))
  app.edit((w) => (journalDay(w, date).note = 'keep'))
  const continued = app.data
  assert.ok(app.undo(moved))
  assert.deepEqual(app.data.tasks, w.tasks)
  assert.equal(app.data.days[date].note, 'keep')
  assert.ok(app.undo())
  assert.deepEqual(app.data, w)
  assert.equal(app.history.current, undefined)
  assert.equal(app.undo(moved), false)
  assert.ok(app.redo())
  assert.equal(app.data.days[date].note, 'keep')
  assert.ok(app.redo())
  assert.deepEqual(app.data, continued)
  assert.ok(app.undo())
  assert.deepEqual(app.data.tasks, w.tasks)
})

test('a standalone move can be undone after navigation, but not after the outline changes', () => {
  const w = blank(date)
  const item = makeTask('important', 'Errand')
  w.tasks.push(item)
  const app = fixture(w)
  const moved = app.edit((w) => move(w, item.id, { place: date }))
  assert.ok(moved)
  app.history.navigate()
  assert.equal(app.history.current, undefined)
  assert.ok(app.undo(moved))
  assert.deepEqual(app.data, w)
  assert.equal(app.history.canRedo, false, 'a detached toast must not import edits from another view')
  const stale = app.edit((w) => move(w, item.id, { place: date }))
  const recent = app.edit((w) => w.tasks.push(makeTask(date, 'More recent')))
  assert.equal(app.undo(stale), false)
  assert.equal(app.history.current, recent)
  assert.equal(app.data.tasks.at(-1)?.title, 'More recent')
  assert.ok(app.undo())
  assert.ok(app.undo())
  assert.deepEqual(app.data, w)
})

test('date switches keep shared matrix and destination rollover, not unrelated source-day edits', () => {
  const app = fixture()
  app.edit((w) => w.tasks.push(makeTask(date, 'Today')))
  const original = app.data
  app.edit((w) => w.tasks.push(makeTask('both', 'Pending')))
  app.edit((w) => planNextDay(w, date))
  const copied = app.data
  app.history.navigate(tomorrow)
  assert.ok(app.undo())
  assert.equal(
    app.data.tasks.some((t) => t.place === tomorrow),
    false,
  )
  assert.ok(app.undo())
  assert.deepEqual(app.data, original)
  assert.equal(app.history.current, undefined)
  assert.ok(app.redo())
  assert.ok(app.redo())
  assert.deepEqual(app.data, copied)
  assert.ok(app.undo())
  app.history.navigate(date)
  assert.equal(app.history.canRedo, false, 'cannot redo a rollover onto a hidden day')
})

test('redo across dates keeps independent matrix work, not dropped moves or dependent edits', () => {
  const w = blank(date)
  const item = makeTask('both', 'Schedule this')
  w.tasks.push(item)
  const app = fixture(w)
  app.edit((w) => move(w, item.id, { place: date }))
  app.edit((w) => w.tasks.push(makeTask('both', 'Depends on the move')))
  const independent = makeTask('urgent', 'Independent')
  app.edit((w) => w.tasks.push(independent))
  for (let i = 0; i < 3; i++) assert.ok(app.undo())
  app.history.navigate(tomorrow)
  assert.ok(app.redo())
  assert.deepEqual(app.data.tasks, [item, independent])
  assert.equal(app.history.canRedo, false)
  assert.ok(app.undo())
  app.history.navigate()
  assert.equal(app.history.canRedo, false)
})

test('redo refuses a stale list or journal before restoring any part of the edit', () => {
  for (const stale of ['tasks', 'journal']) {
    const app = fixture()
    app.edit((w) => {
      beginDay(w, date)
      journalDay(w, date).note = 'Saved note'
    })
    assert.ok(app.undo())
    const newer = structuredClone(app.data)
    if (stale === 'tasks') newer.tasks.push(makeTask(date, 'Newer task'))
    else journalDay(newer, date).note = 'Newer note'
    const expected = structuredClone(newer)
    assert.equal(app.history.redo(newer), false)
    assert.deepEqual(newer, expected)
    assert.equal(app.history.canRedo, false)
  }
})

test('switching dates invalidates stale matrix edits behind a move to the hidden day', () => {
  const app = fixture()
  const shared = app.edit((w) => w.tasks.push(makeTask('urgent', 'Independent')))
  const item = makeTask('important', 'Schedule this')
  app.edit((w) => w.tasks.push(item))
  app.edit((w) => move(w, item.id, { place: date }))
  app.history.navigate(tomorrow)
  assert.equal(app.history.current, shared)
  assert.ok(app.undo())
  assert.ok(app.data.tasks.some((t) => t.id === item.id && t.place === date))
  assert.equal(app.history.current, undefined)
})

test('undo deleting the final task restores the original journal state; stale journal edits are refused', () => {
  const w = blank(date)
  const task = makeTask(date, 'Only task')
  w.tasks.push(task)
  const app = fixture(w)
  app.edit((w) => {
    remove(w, task.id)
    journalDay(w, date)
  })
  assert.ok(app.undo())
  assert.deepEqual(app.data, w)
  const note = app.edit((w) => (journalDay(w, date).note = 'Initial'))
  const newer = structuredClone(app.data)
  newer.days[date].note = 'Changed outside history'
  assert.equal(app.history.restore(newer, note!), false)
  assert.equal(newer.days[date].note, 'Changed outside history')
  assert.equal(app.history.current, undefined)
})
