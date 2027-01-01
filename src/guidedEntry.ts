import { daysIn, monthGap, monthOf, pad, shiftMonth, validDay } from './calendar.ts'
import { firstMeal, insert } from './dayPlan.ts'
import {
  activitySuggestions,
  defaultProjectGroup,
  groupActivity,
  namedGroup,
  putGroup,
  type GroupChoice,
} from './groups.ts'
import { axisFor, currentSlot, extendMonths, type Layer } from './horizons.ts'
import { addBar, parseTex } from './tex.ts'
import { chartView, revealInterval } from './viewport.ts'
import { calendarPlan, type Page, type Plan, type Task, type Workspace } from './workspace.ts'

export type Entry = { name: string; start: string; end: string; editedEnd?: boolean }
export const byMonth = (page: Page) => page === 'vision' || page === 'projects'

// Through dates are inclusive. A month from Jan 17 runs through Feb 16;
// starting on Jan 31 stops at the end of February rather than spilling into March.
export function defaultThrough(page: Page, start: string) {
  if (!validDay(byMonth(page) ? `${start}-01` : start)) return ''
  if (page === 'daily') return start
  if (byMonth(page)) {
    const end = shiftMonth(start, page === 'vision' ? 35 : 5)
    return validDay(`${end}-01`) ? end : '9999-12'
  }
  const day = Number(start.slice(8))
  const month = monthOf(start)
  if (day === 1 || month === '9999-12') return `${month}-${daysIn(month)}`
  const next = shiftMonth(start, 1)
  return `${next}-${pad(Math.min(day - 1, daysIn(next)))}`
}

export function setupEntries(now: string) {
  function empty(page: Page): Entry {
    const start = byMonth(page) ? monthOf(now) : now
    return { name: '', start, end: defaultThrough(page, start) }
  }
  return {
    vision: empty('vision'),
    projects: empty('projects'),
    monthly: empty('monthly'),
    daily: empty('daily'),
  }
}

export function dateError(page: Page, { start, end }: Entry) {
  const valid = (value: string) => validDay(byMonth(page) ? `${value}-01` : value)
  if (!valid(start) || (page !== 'daily' && !valid(end)))
    return byMonth(page) ? 'Enter valid months as YYYY-MM.' : 'Choose a valid date.'
  if (page === 'daily') return
  if (end < start) return 'The end must be on or after the start.'
  if (page === 'monthly' && monthGap(start, end) > 1) return 'Choose an end date in this month or the next.'
}

// A month is a calendar page, not a list of unrelated projects. A copied or
// imported chart can coexist with it without replacing the working calendar.
export function workingMonth(w: Workspace, month: string): Plan | undefined {
  const matches = (p: Plan) =>
    p.layer === 'monthly' && (p.calendarMonth ?? axisFor('monthly', parseTex(p.source))?.start) === month
  return (
    w.plans.find((p) => p.managed && matches(p)) ?? w.plans.find((p) => p.managed === undefined && matches(p))
  )
}

export function ensureMonth(w: Workspace, month: string, today: string) {
  const existing = workingMonth(w, month)
  if (existing) return existing
  if (!validDay(month + '-01')) throw Error('Choose a valid month.')
  const plan = calendarPlan('monthly', month, today)
  w.plans.unshift(plan)
  return plan
}

export function addDayEntry(w: Workspace, task: Task) {
  const before = firstMeal(w.tasks.filter((t) => t.place === task.place))
  insert(w, task, { place: task.place, before })
}

function appendEntry(plan: Plan, entry: Entry) {
  if (plan.draft !== undefined)
    throw Error('Apply or discard the existing LaTeX draft before adding an entry here.')
  let chart = parseTex(plan.source)
  const axis = axisFor(plan.layer, chart, plan.calendarMonth)
  if (!axis) throw Error('This calendar has custom headings. Add the activity directly in the timeline.')
  const start = currentSlot(axis, entry.start)
  const end = currentSlot(axis, entry.end)
  if (!entry.name.trim() || start === null || end === null || start < chart.first || start > end)
    throw Error(`Choose dates in this plan, starting ${axis.start} or later.`)
  const view = plan.viewport && chartView(chart, axis, plan.viewport).viewport
  if (end > chart.last) chart = parseTex(extendMonths(chart, end))
  return {
    source: addBar(chart, entry.name.trim(), start, end),
    viewport: view && revealInterval(view, chart, start, end),
  }
}

// Keep the real calendar pages. Prepare both segments before changing either,
// so an existing draft or an unsupported chart cannot leave a partial goal.
function addMonthlyEntry(w: Workspace, entry: Entry, today: string, choice?: GroupChoice) {
  const start = monthOf(entry.start)
  const end = monthOf(entry.end)
  const group =
    typeof choice === 'string' ? workingMonth(w, start)?.groups?.find((g) => g.id === choice) : choice
  if (choice && !group) throw Error('This group is no longer available.')
  const pages = (start === end ? [start] : [start, end]).map((month) => {
    const existing = workingMonth(w, month)
    const plan = existing ? structuredClone(existing) : calendarPlan('monthly', month, today)
    const { source } = appendEntry(plan, {
      name: entry.name,
      start: month === start ? entry.start : `${month}-01`,
      end: month === end ? entry.end : `${month}-${daysIn(month)}`,
    })
    plan.source = source
    if (group) {
      const local = namedGroup(plan.groups ?? [], group.name)
      groupActivity(
        plan,
        parseTex(source).rows.length - 1,
        local?.id ?? { name: group.name, color: group.color ?? 'blue' },
      )
    }
    return { plan, existing }
  })
  for (const { plan, existing } of pages) {
    if (existing) Object.assign(existing, plan)
    else w.plans.push(plan)
  }
  return pages[0].existing ?? pages[0].plan
}

export function addVisionGoal(w: Workspace, choice: GroupChoice, today: string) {
  const existing = w.plans.find((p) => p.layer === 'vision' && p.managed)
  const plan = existing ?? calendarPlan('vision', today.slice(0, 4) + '-01', today)
  if (plan.draft !== undefined) throw Error('Apply or discard the existing LaTeX draft before adding a goal.')
  if (typeof choice !== 'string') putGroup(plan, undefined, choice.name, [], choice.color)
  if (!existing) w.plans.unshift(plan)
  return plan
}

export function addGuidedEntry(w: Workspace, layer: Layer, entry: Entry, today: string, group?: GroupChoice) {
  const issue = dateError(layer, entry)
  if (issue) throw Error(issue)
  if (layer === 'monthly') return addMonthlyEntry(w, entry, today, group)
  // Never silently rewrite a personal imported source file to make it fit.
  const existing = w.plans.find((p) => p.layer === layer && p.managed)
  const plan = existing ?? calendarPlan(layer, entry.start.slice(0, 4) + '-01', today)
  const { source, viewport } = appendEntry(plan, entry)
  const choice =
    group ??
    (layer === 'projects'
      ? defaultProjectGroup(plan.groups ?? [], activitySuggestions(w.plans, 'vision'))
      : '')
  if (choice) groupActivity(plan, parseTex(source).rows.length - 1, choice)
  if (viewport) plan.viewport = viewport
  plan.source = source
  if (!existing) w.plans.unshift(plan)
  return plan
}
