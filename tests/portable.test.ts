import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { loadWorkspace, persist } from '../src/portable.ts'
import { blank } from '../src/workspace.ts'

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

test('a missing browser primary pauses autosave until explicit recovery from the previous copy', (t) => {
  const items = browser(t)
  assert.equal(loadWorkspace().error, undefined)
  const saved = blank('2027-01-10')
  items.set(previous, JSON.stringify(saved))
  const { current, recovery, error } = loadWorkspace()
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

test('browser autosave cannot overwrite a newer workspace format', (t) => {
  const items = browser(t)
  const future = JSON.stringify({ ...blank(), version: 4 })
  items.set(key, future)
  assert.ok(loadWorkspace().error)
  assert.ok(persist(blank()))
  assert.equal(items.get(key), future)
  assert.equal(items.has(previous), false)
})

test('only explicit desktop restore requests a pre-restore copy', (t) => {
  const calls: unknown[][] = []
  const save = (...args: unknown[]) => {
    calls.push(args)
    return null
  }
  stub(t, 'window', { plannerDesktop: { save } })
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
