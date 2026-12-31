// A countdown, not a timesheet. There is deliberately no workspace dependency.
export const minutes = { focus: 25, short: 5, long: 15 }
export type Phase = keyof typeof minutes
export type Timer = { phase: Phase; completed: number; remaining: number; endAt?: number }
export function ready(phase: Phase = 'focus', completed = 0): Timer {
  return { phase, completed, remaining: minutes[phase] * 60000 }
}
export function remaining(t: Timer, now: number) {
  return t.endAt === undefined ? t.remaining : Math.max(0, t.endAt - now)
}
export function playPause(t: Timer, now: number): Timer {
  if (t.endAt === undefined) return { ...t, endAt: now + t.remaining }
  return { ...t, remaining: remaining(t, now), endAt: undefined }
}
export function advance(t: Timer, finished: boolean): Timer {
  if (t.phase !== 'focus') return ready('focus', t.completed)
  if (!finished) return ready('short', t.completed)
  const count = (t.completed + 1) % 4
  return ready(count === 0 ? 'long' : 'short', count)
}
export function nextIfElapsed(t: Timer, now: number, autoStart: boolean): Timer | undefined {
  if (t.endAt === undefined || now < t.endAt) return undefined
  const next = advance(t, true)
  // On wake, start one full interval instead of replaying missed cycles.
  return autoStart ? playPause(next, now) : next
}
export function clockText(ms: number) {
  const seconds = Math.ceil(ms / 1000)
  return [Math.floor(seconds / 60), seconds % 60].map((n) => String(n).padStart(2, '0')).join(':')
}
