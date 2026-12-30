import { dayOf, daysIn, monthOf, shiftDay, validDay } from './calendar.ts'
import { dayFocus } from './dayPlan.ts'
import { recordedDays, type Task, type Workspace } from './workspace.ts'

export type FocusEntry = { date: string; total: string }

// recordedDays is newest first and excludes the matrix and review copies. Index the
// task roots once so dayFocus doesn't rescan years of unrelated tasks for every date.
export function historyMonths(data: Workspace) {
  const tasks: Record<string, Task[]> = {}
  for (const task of data.tasks) (tasks[task.place] ??= []).push(task)
  const months = new Map<string, FocusEntry[]>()
  for (const date of recordedDays(data)) {
    const { total } = dayFocus({ ...data, tasks: tasks[date] ?? [] }, date)
    if (total === '' && !data.days[date]?.note.trim()) continue
    const month = monthOf(date)
    if (!months.has(month)) months.set(month, [])
    months.get(month)!.push({ date, total })
  }
  return months
}

// This list follows the selected local day, independently of what was logged.
export function recentWeeks(selected: string) {
  const weeks = new Map<string, string[]>()
  for (let offset = 0; offset < 30; offset++) {
    const date = shiftDay(selected, -offset)
    if (!validDay(date)) break
    const monday = shiftDay(date, -((dayOf(date).getDay() + 6) % 7))
    if (!weeks.has(monday)) weeks.set(monday, [])
    weeks.get(monday)!.push(date)
  }
  return weeks
}

// A full calendar month, not a sequence of evenly spaced records. Convert the
// exact totals to numbers only for geometry, never for the values people read.
export function focusPlot(month: string, entries: FocusEntry[]) {
  const recorded = entries.filter((day) => day.total !== '').reverse()
  const last = daysIn(month)
  const x = (day: number) => `${((day - 1) * 100) / (last - 1)}%`
  const peak = Math.max(0, ...recorded.map(({ total }) => Number(total))) || 1
  const unit = Math.max(Number.MIN_VALUE, 10 ** Math.floor(Math.log10(peak / 4)))
  const step = [1, 2, 2.5, 5, 10].map((n) => n * unit).find((n) => n >= peak / 4)!
  const count = Math.ceil(peak / step)
  const y = (hours: number) => `${100 - (hours / (step * count)) * 100}%`
  const ticks = Array.from({ length: count + 1 }, (_, i) => ({
    y: y(i * step),
    label: Number((i * step).toPrecision(3)),
  }))
  const points = recorded.map(({ date, total }, i) => {
    const day = Number(date.slice(-2))
    const connected = i > 0 && day === Number(recorded[i - 1].date.slice(-2)) + 1
    return { date, total, x: x(day), y: y(Number(total)), connected }
  })
  return { points, ticks, last, x }
}
