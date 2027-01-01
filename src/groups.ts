import { nextGroupColor, type GroupColor } from './groupColors.ts'
import { parseTex, rowIdentity, swapRows, type Chart } from './tex.ts'
import { uid, type Plan, type PlanGroup } from './workspace.ts'

export const rowGroup = (groups: PlanGroup[] | undefined, row: number) =>
  groups?.find((g) => g.rows.includes(row))

// A string is a saved group ID (or '' for Ungrouped). A new group stays
// local to the form until its activity is successfully committed.
export type GroupChoice = string | { name: string; color: GroupColor; custom?: boolean; parent?: string }
export type Suggestion = { name: string; parent?: string; color?: GroupColor }

const key = (name: string) => name.trim().toLowerCase()
export const namedGroup = (groups: PlanGroup[], name: string) => groups.find((g) => key(g.name) === key(name))

// Suggestions describe their source, not a persistent link between charts.
export function activitySuggestions(plans: Plan[], layer: 'vision' | 'projects') {
  const options = new Map<string, Suggestion>()
  for (const p of plans) {
    if (p.layer !== layer) continue
    parseTex(p.source).rows.forEach((row, i) => {
      const group = rowGroup(p.groups, i)
      for (const bar of row) {
        const name = bar.label.trim()
        if (bar.separator || !name) continue
        const id = JSON.stringify([key(name), key(group?.name ?? '')])
        if (!options.has(id))
          options.set(id, group ? { name, parent: group.name, color: group.color ?? 'blue' } : { name })
      }
    })
  }
  return [...options.values()]
}

export function withPendingActivity(
  saved: Suggestion[],
  label: string,
  groups: PlanGroup[],
  choice: GroupChoice,
) {
  const name = label.trim()
  if (!name) return saved
  const group = typeof choice === 'string' ? groups.find((g) => g.id === choice) : choice
  const parent = group?.name.trim()
  const pending: Suggestion = parent ? { name, parent, color: group?.color ?? 'blue' } : { name }
  return [
    pending,
    ...saved.filter((g) => key(g.name) !== key(name) || key(g.parent ?? '') !== key(parent ?? '')),
  ]
}

export function suggestedGroup(groups: PlanGroup[], suggestion: Suggestion): GroupChoice {
  return (
    namedGroup(groups, suggestion.name)?.id ?? {
      ...suggestion,
      color: suggestion.color ?? nextGroupColor(groups),
    }
  )
}

export function defaultProjectGroup(groups: PlanGroup[], goals: Suggestion[], pending = false): GroupChoice {
  if (goals.length && (pending || goals.length === 1)) return suggestedGroup(groups, goals[0])
  return !goals.length && groups.length === 1 ? groups[0].id : ''
}

export function groupChoiceError(groups: PlanGroup[], choice: GroupChoice) {
  if (typeof choice === 'string') return
  if (!choice.name.trim()) return 'Enter a group name or choose Ungrouped.'
  if (namedGroup(groups, choice.name)) return 'Choose that existing group from the list.'
}

export function groupActivity(plan: Plan, row: number, choice: GroupChoice) {
  if (typeof choice === 'string') return assignRow(plan.groups ?? [], row, choice)
  const error = groupChoiceError(plan.groups ?? [], choice)
  if (error) throw Error(error)
  putGroup(plan, undefined, choice.name, [row], choice.color)
}

export function putGroup(
  plan: Plan,
  id: string | undefined,
  name: string,
  rows: number[],
  color?: GroupColor,
) {
  const groups = (plan.groups ??= [])
  let group = groups.find((g) => g.id === id)
  if (!group) {
    group = { id: uid(), name: name.trim(), rows: [], color: color ?? nextGroupColor(groups) }
    groups.push(group)
  }
  if (color) group.color = color
  group.name = name.trim()
  const assigned = new Set(rows)
  for (const other of groups) if (other !== group) other.rows = other.rows.filter((i) => !assigned.has(i))
  group.rows = [...group.rows.filter((i) => assigned.has(i)), ...rows.filter((i) => !group.rows.includes(i))]
  return group
}
export function assignRow(groups: PlanGroup[], row: number, id: string) {
  const target = groups.find((g) => g.id === id)
  if (id && !target) throw Error('This group is no longer available.')
  for (const group of groups) group.rows = group.rows.filter((i) => i !== row)
  if (target) {
    target.rows.push(row)
    target.folded = false
  }
}
export function removeRowIndex(groups: PlanGroup[], row: number, shifts: boolean) {
  for (const g of groups) g.rows = g.rows.filter((i) => i !== row).map((i) => (shifts && i > row ? i - 1 : i))
}
export function reorderGroup(groups: PlanGroup[], id: string, dir: -1 | 1) {
  const at = groups.findIndex((g) => g.id === id)
  if (at < 0 || !groups[at + dir]) return
  groups.splice(at + dir, 0, ...groups.splice(at, 1))
}
export function reorderRow(chart: Chart, groups: PlanGroup[], row: number, dir: -1 | 1) {
  const group = rowGroup(groups, row)
  const grouped = new Set(groups.flatMap((g) => g.rows))
  const rows = group?.rows ?? chart.rows.map((_, i) => i).filter((i) => !grouped.has(i))
  const target = rows[rows.indexOf(row) + dir]
  if (target === undefined) throw Error('Choose a row in the same group.')
  return swapRows(chart, row, target)
}

// Visual edits supply their exact row index. For raw LaTeX editing, match
// complete rows first, then unique label sequences. Never move a surviving
// group onto a new row just because the old row was deleted.
export function reconcileRows(groups: PlanGroup[], before: Chart, after: Chart) {
  const mapping = new Map<number, number>()
  const free = new Set(after.rows.map((_, i) => i))
  function match(key: typeof rowIdentity) {
    function index(chart: Chart, available: (i: number) => boolean) {
      const positions = new Map<string, number[]>()
      chart.rows.forEach((row, i) => {
        if (!available(i)) return
        const k = key(chart, row)
        const list = positions.get(k) ?? []
        list.push(i)
        positions.set(k, list)
      })
      return positions
    }
    const old = index(before, (i) => !mapping.has(i))
    const current = index(after, (i) => free.has(i))
    for (const [k, indices] of old) {
      const matches = current.get(k)
      if (!matches || matches.length !== indices.length) continue
      indices.forEach((i, n) => {
        mapping.set(i, matches[n])
        free.delete(matches[n])
      })
    }
  }
  match(rowIdentity)
  match((_, row) => JSON.stringify(row))
  match((_, row) => JSON.stringify(row.map((b) => b.rawLabel)))
  if (before.rows.length === after.rows.length) {
    for (const index of free) if (!mapping.has(index)) mapping.set(index, index)
  }
  for (const group of groups) group.rows = group.rows.flatMap((i) => mapping.get(i) ?? [])
}
