import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { advance, nextIfElapsed, playPause, ready } from '../src/pomodoro.ts'

const minute = 60_000

test('Auto-start runs each full break, including the fourth long break, then returns to focus', () => {
  let now = 0
  let timer = playPause(ready(), now)
  for (let round = 1; round <= 4; round++) {
    now += 25 * minute
    assert.equal(nextIfElapsed(timer, now - 1, true), undefined)
    const rest = nextIfElapsed(timer, now, true)
    assert.ok(rest)
    assert.equal(rest.phase, round === 4 ? 'long' : 'short')
    now += (round === 4 ? 15 : 5) * minute
    assert.equal(rest.endAt, now)
    const focus = nextIfElapsed(rest, now, true)
    assert.ok(focus)
    assert.equal(focus.phase, 'focus')
    assert.equal(focus.endAt, now + 25 * minute)
    timer = focus
  }
  assert.equal(timer.completed, 0)
})

test('A delayed wake starts just one new interval; another wake event does not finish it', () => {
  const wake = 12 * 60 * minute
  const next = nextIfElapsed(playPause(ready(), 0), wake, true)
  assert.ok(next)
  assert.deepEqual(next, { ...ready('short', 1), endAt: wake + 5 * minute })
  assert.equal(nextIfElapsed(next, wake, true), undefined)
})

test('Auto-start leaves manual actions alone and turning it off restores waiting at completion', () => {
  const running = playPause(ready('focus', 3), 0)
  const paused = playPause(running, minute)
  const later = 60 * minute
  for (const stopped of [ready(), paused, advance(running, false)]) {
    assert.equal(nextIfElapsed(stopped, later, true), undefined)
  }
  const resumed = playPause(paused, later)
  assert.equal(resumed.endAt, later + 24 * minute)
  assert.deepEqual(nextIfElapsed(resumed, later + 24 * minute, false), ready('long'))
  assert.deepEqual(nextIfElapsed(playPause(ready('long'), 0), later, false), ready())
})
