import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import {
  loadDayZoom,
  loadExamples,
  loadPlanZoom,
  loadWorkspace,
  persist,
  rememberDayZoom,
  rememberExamples,
  rememberPlanZoom,
} from '../src/portable.ts'
import { blank, decode } from '../src/workspace.ts'

const key = 'multi-resolution-planning.workspace'
const previous = `${key}.previous`

function stub(t: TestContext, name: string, value: unknown) {
  const original = Object.getOwnPropertyDescriptor(globalThis, name)
  Object.defineProperty(globalThis, name, { configurable: true, value })
  t.after(() => {
    if (original) Object.defineProperty(globalThis, name, original)
    else Reflect.deleteProperty(globalThis, name)
  })
}

function browser(t: TestContext) {
  const items = new Map<string, string>()
  stub(t, 'window', {})
  stub(t, 'localStorage', {
    getItem: (name: string) => items.get(name) ?? null,
    setItem: (name: string, value: string) => items.set(name, value),
  })
  return items
}

test('Day zoom uses a bounded device preference, never workspace or backup data', (t) => {
  const items = browser(t)
  const saved = JSON.stringify(blank('2027-01-01'))
  items.set(key, saved)
  assert.equal(loadDayZoom(), 100)
  for (const value of [80, 105, 125]) {
    rememberDayZoom(value)
    assert.equal(loadDayZoom(), value)
  }
  assert.deepEqual(
    [...items],
    [
      [key, saved],
      ['multi-resolution-planning.ui.day-zoom', '125'],
    ],
  )
  for (const bad of ['79', '126', '110.5', '100px', 'Infinity']) {
    items.set('multi-resolution-planning.ui.day-zoom', bad)
    assert.equal(loadDayZoom(), 100)
  }
})

test('Gantt overview zoom is bounded and local to each tab, separate from Day and plan data', (t) => {
  const items = browser(t)
  const saved = JSON.stringify(blank('2027-01-01'))
  items.set(key, saved)
  const layers = ['vision', 'projects', 'monthly'] as const
  assert.deepEqual(layers.map(loadPlanZoom), [100, 100, 100])
  assert.deepEqual([...items], [[key, saved]])
  rememberDayZoom(90)
  rememberPlanZoom('vision', 50)
  rememberPlanZoom('projects', 74)
  rememberPlanZoom('monthly', 125)
  assert.deepEqual(layers.map(loadPlanZoom), [50, 74, 125])
  assert.deepEqual(
    [...items],
    [
      [key, saved],
      ['multi-resolution-planning.ui.day-zoom', '90'],
      ['multi-resolution-planning.ui.plan-zoom.vision', '50'],
      ['multi-resolution-planning.ui.plan-zoom.projects', '74'],
      ['multi-resolution-planning.ui.plan-zoom.monthly', '125'],
    ],
  )
  for (const bad of ['49', '126', '80.5', '75%', 'Infinity']) {
    items.set('multi-resolution-planning.ui.plan-zoom.projects', bad)
    assert.deepEqual(layers.map(loadPlanZoom), [50, 100, 125])
  }
})

test('example visibility is a local preference independent of the workspace and its version', (t) => {
  const items = browser(t)
  const saved = JSON.stringify(blank('2027-01-01'))
  items.set(key, saved)
  assert.equal(loadExamples(loadWorkspace().fresh), false)
  assert.deepEqual([...items], [[key, saved]])
  items.clear()
  assert.equal(loadExamples(loadWorkspace().fresh), true)
  assert.equal(items.has(key), false)
  items.set(key, saved)
  assert.equal(loadExamples(loadWorkspace().fresh), true)
  rememberExamples(false)
  assert.equal(loadExamples(false), false)
  rememberExamples(true)
  assert.equal(loadExamples(false), true)
  assert.equal(items.get(key), saved)
  assert.equal(items.has(previous), false)
})

test('blocked display preferences fall back to defaults without throwing', (t) => {
  const denied = () => {
    throw Error('Preference storage unavailable')
  }
  stub(t, 'localStorage', { getItem: denied, setItem: denied, removeItem: denied })
  assert.equal(loadDayZoom(), 100)
  rememberDayZoom(120)
  assert.equal(loadPlanZoom('monthly'), 100)
  rememberPlanZoom('monthly', 60)
  assert.equal(loadExamples(true), true)
  assert.equal(loadExamples(false), false)
  rememberExamples(false)
  rememberExamples(true)
})

test('a missing browser primary pauses autosave until explicit recovery from the previous copy', (t) => {
  const items = browser(t)
  assert.equal(loadWorkspace().fresh, true)
  assert.equal(loadWorkspace().error, undefined)
  const saved = blank('2027-01-10')
  items.set(previous, JSON.stringify(saved))
  const { current, recovery, error, fresh } = loadWorkspace()
  assert.equal(fresh, false)
  assert.ok(error)
  assert.equal(current, undefined)
  assert.deepEqual(recovery, saved)
  assert.ok(persist(blank()))
  assert.equal(items.has(key), false)
  assert.equal(persist(recovery!, 'recover'), null)
  assert.deepEqual(JSON.parse(items.get(key)!), saved)
  assert.equal(items.get(previous), JSON.stringify(saved))
  assert.equal(persist({ ...saved, welcome: false }), null)
})

test('startup opens a v3 browser workspace as v4 and retains the original on first save', (t) => {
  const items = browser(t)
  const next = blank('2027-01-10')
  const original = JSON.stringify({ ...next, version: 3 }, null, 2)
  items.set(key, original)
  const { current, error } = loadWorkspace()
  assert.equal(error, undefined)
  assert.deepEqual(current, next)
  assert.equal(current.version, 4)
  assert.equal(items.get(key), original)
  assert.equal(persist(current), null)
  assert.equal(items.get(previous), original)
  assert.deepEqual(JSON.parse(items.get(key)!), next)
  assert.deepEqual(loadWorkspace().current, next)
})

test('browser save, restore and recovery cannot overwrite a newer workspace format', (t) => {
  const items = browser(t)
  const future = JSON.stringify({ ...blank(), version: 6 })
  items.set(key, future)
  const loaded = loadWorkspace()
  assert.ok(loaded.error)
  assert.equal(loaded.fresh, false)
  for (const mode of ['save', 'restore', 'recover'] as const) assert.match(persist(blank(), mode)!, /newer/)
  assert.deepEqual([...items], [[key, future]])
})

test('browser custom color opt-in retains original text and survives undo, restart and older imports', (t) => {
  const items = browser(t)
  const original = blank('2027-01-10')
  const raw = JSON.stringify(original, null, 2)
  items.set(key, raw)
  const { current, fresh } = loadWorkspace()
  assert.equal(fresh, false)
  assert.ok(current)
  assert.equal(current.version, 4)
  current.plans[0].groups = [{ id: 'g', name: 'Practice', rows: [], color: '#12ABcd' }]
  assert.equal(persist(current), null)
  const upgraded = { ...current, version: 5 }
  assert.deepEqual(loadWorkspace().current, upgraded)
  assert.equal(items.get(previous), raw)
  assert.equal(persist(original), null)
  assert.deepEqual(loadWorkspace().current, { ...original, version: 5 })
  const older = decode(JSON.stringify({ ...original, welcome: false, version: 3 }))
  assert.equal(persist(older, 'restore'), null)
  assert.deepEqual(loadWorkspace().current, { ...older, version: 5 })
  const copies = [...items.keys()].filter((k) => k.startsWith(`${key}.before-upgrade.`))
  assert.equal(copies.length, 1)
  assert.equal(items.get(copies[0]), raw)
})

test('browser upgrade on restore stops before rotating either copy if the safety copy fails', (t) => {
  const items = browser(t)
  const raw = JSON.stringify(blank())
  items.set(key, raw)
  items.set(previous, JSON.stringify(blank()))
  loadWorkspace()
  const original = new Map(items)
  const backup = decode(JSON.stringify({ ...blank(), version: 5 }))
  const mock = t.mock.method(localStorage, 'setItem', (name: string) => {
    assert.ok(name.startsWith(`${key}.before-upgrade.`))
    throw Error('Storage full')
  })
  assert.match(persist(backup, 'restore')!, /Storage full/)
  assert.deepEqual(items, original)
  mock.mock.restore()
  const primary = t.mock.method(localStorage, 'setItem', (name: string, value: string) => {
    if (name === key) throw Error('Primary full')
    items.set(name, value)
  })
  assert.match(persist(backup, 'restore')!, /Primary full/)
  assert.equal(items.get(key), raw)
  primary.mock.restore()
  assert.equal(persist(backup, 'restore'), null)
  assert.deepEqual(loadWorkspace().current, backup)
  assert.equal([...items.values()].filter((text) => text === raw).length, 2)
})

test('damaged v5 with a valid v4 previous copy recovers without losing either original or downgrading', (t) => {
  const items = browser(t)
  const earlier = blank()
  items.set(previous, JSON.stringify(earlier))
  const damaged = blank()
  damaged.version = 5
  damaged.plans[0].groups = [{ id: 'g', name: 'Practice', rows: [], color: '#abc' }]
  const raw = JSON.stringify(damaged)
  items.set(key, raw)
  const { current, recovery, error } = loadWorkspace()
  assert.equal(current, undefined)
  assert.match(error!, /color/)
  assert.deepEqual(recovery, earlier)
  assert.match(persist(damaged, 'recover')!, /color/)
  assert.equal(items.get(key), raw)
  assert.equal(persist(recovery!, 'recover'), null)
  assert.deepEqual(loadWorkspace().current, { ...earlier, version: 5 })
  assert.equal(items.get(previous), JSON.stringify(earlier))
  assert.ok([...items].some(([k, v]) => k.startsWith(`${key}.damaged.`) && v === raw))
})

test('only explicit desktop restore requests a pre-restore copy', (t) => {
  const calls: unknown[][] = []
  const save = (...args: unknown[]) => {
    calls.push(args)
    return null
  }
  const load = () => ({ data: null, path: 'test' })
  stub(t, 'window', { plannerDesktop: { load, save } })
  assert.equal(loadWorkspace().fresh, true)
  const data = blank()
  const json = JSON.stringify(data)
  assert.equal(persist(data), null)
  assert.equal(persist(data, 'restore'), null)
  assert.equal(persist(data, 'recover'), null)
  assert.deepEqual(calls, [
    [json, false, false],
    [json, false, true],
    [json, true, false],
  ])
})

test('desktop restore re-encodes a migrated v1 backup for a v5 profile before the disk downgrade check', (t) => {
  const upgraded = JSON.stringify({ ...blank(), version: 5 })
  let saved: string | undefined
  const load = () => ({ data: upgraded, path: 'test' })
  const save = (json: string) => {
    saved = json
    return null
  }
  stub(t, 'window', { plannerDesktop: { load, save } })
  assert.equal(loadWorkspace().current?.version, 5)
  const legacy = { ...blank(), version: 1, theme: undefined, daySnapshots: undefined }
  const incoming = decode(JSON.stringify(legacy))
  assert.equal(incoming.version, 4)
  assert.equal(persist(incoming, 'restore'), null)
  assert.deepEqual(decode(saved!), { ...incoming, version: 5 })
})
