import { shiftDay, validDay } from './calendar.ts'
import { allBlocks, isMatrix, makeTask, uid, type Block, type Workspace } from './workspace.ts'

// Show the two day anchors without creating journal entries for dates merely visited.
export function freshDay(w: Workspace, date: string) {
  return date >= '2027-01-01' && validDay(date) && !w.days[date] && !w.tasks.some((t) => t.place === date)
}
export function beginDay(w: Workspace, date: string) {
  if (!freshDay(w, date)) return
  const lunch = { ...makeTask(date, 'Lunch', 'heading'), meal: 'lunch' as const }
  const dinner = { ...makeTask(date, 'Dinner', 'heading'), meal: 'dinner' as const }
  w.tasks.push(lunch, dinner)
  return lunch.id
}
export const firstMeal = (items: Block[]) => items.find((t) => t.kind === 'heading' && t.meal)?.id

export const actionable = (b: Block) => b.kind === 'task' || b.kind === 'toggle'
const carriesForward = (b: Block) => !actionable(b) || !b.done
export function hasPendingWork(b: Block): boolean {
  return carriesForward(b) || b.steps.some(hasPendingWork)
}
export type Target = { place: string; parent?: string; before?: string; keepParent?: boolean }
export type Position = { item: Block; place: string; parent?: Block; siblings: Block[]; index: number }

export function locate(w: Workspace, id: string): Position | undefined {
  function visit(items: Block[], place: string, parent?: Block): Position | undefined {
    for (const [index, item] of items.entries()) {
      if (item.id === id) return { item, place, parent, siblings: items, index }
      const match = visit(item.steps, place, item)
      if (match) return match
    }
  }
  for (const root of w.tasks) {
    if (root.id === id) {
      const siblings = w.tasks.filter((x) => x.place === root.place)
      return { item: root, place: root.place, siblings, index: siblings.indexOf(root) }
    }
    const child = visit(root.steps, root.place, root)
    if (child) return child
  }
}
export function originalPosition(p: Position): Target {
  return { place: p.place, parent: p.parent?.id, before: p.siblings[p.index + 1]?.id, keepParent: true }
}
export function remove(w: Workspace, id: string) {
  const p = locate(w, id)
  if (!p) return
  if (p.parent) p.parent.steps.splice(p.index, 1)
  else
    w.tasks.splice(
      w.tasks.findIndex((t) => t.id === id),
      1,
    )
}
function destination(w: Workspace, to: Target) {
  if (!isMatrix(to.place) && !validDay(to.place)) throw Error('Choose a valid date or quadrant.')
  if (!to.parent) return
  const p = locate(w, to.parent)
  if (!p || p.place !== to.place) throw Error('That parent has moved. Try again.')
  return p.item
}
export function insert(w: Workspace, item: Block, to: Target) {
  const parent = destination(w, to)
  if (parent) {
    if (!to.keepParent) {
      parent.folded = false
      if (parent.kind === 'task' && !parent.steps.length) parent.kind = 'toggle'
    }
    const index = parent.steps.findIndex((b) => b.id === to.before)
    parent.steps.splice(index < 0 ? parent.steps.length : index, 0, item)
  } else {
    const before =
      to.before ?? (isMatrix(to.place) || item.meal || to.keepParent ? undefined : beginDay(w, to.place))
    const index = w.tasks.findIndex((t) => t.id === before && t.place === to.place)
    w.tasks.splice(index < 0 ? w.tasks.length : index, 0, { ...item, place: to.place })
  }
}
export function move(w: Workspace, id: string, to: Target) {
  const p = locate(w, id)
  if (!p || to.before === id) return
  destination(w, to)
  if (to.parent && [...allBlocks([p.item])].some((b) => b.id === to.parent))
    throw Error('A task cannot be nested inside itself.')
  if (to.place !== p.place && [...allBlocks([p.item])].some((b) => !!b.hours))
    throw Error(
      'This task has time logged for this date. Use Plan tomorrow for an unfinished copy, or clear the hours first.',
    )
  const item = { ...p.item }
  if ('place' in item) delete item.place
  remove(w, id)
  // Undoing a move into a pristine day must also undo its generated anchors.
  if (to.keepParent && to.place !== p.place && !isMatrix(p.place)) {
    const left = w.tasks.filter((t) => t.place === p.place)
    if (
      left.length === 2 &&
      left[0].meal === 'lunch' &&
      left[1].meal === 'dinner' &&
      left.every(
        (t) =>
          t.kind === 'heading' &&
          t.title.toLowerCase() === t.meal &&
          !t.copiedFrom &&
          !t.note &&
          !t.steps.length,
      )
    )
      w.tasks = w.tasks.filter((t) => t.place !== p.place)
  }
  insert(w, item, to)
}

// Keep only flags and content, not the identity, place or time log of yesterday's item.
// Match by identity instead of title: the same label can occur under two headings.
export function planNextDay(w: Workspace, from: string) {
  const date = shiftDay(from, 1)
  if (!validDay(from) || !validDay(date)) throw Error('There is no next date in this calendar.')
  const existing = new Map<string, Block>()
  for (const block of allBlocks(w.tasks.filter((t) => t.place === date))) {
    if (block.copiedFrom) existing.set(block.copiedFrom, block)
  }
  let added = 0
  function copy(items: Block[], parent?: Block, before?: number): number {
    const siblings: Block[] = parent?.steps ?? w.tasks
    let at = before ?? siblings.length
    // Walk backwards so the next copied sibling anchors a new task in its
    // original section. Never reorder or overwrite edits made on tomorrow's plan.
    for (let i = items.length - 1; i >= 0; i--) {
      const block = items[i]
      if (!carriesForward(block)) {
        // Keep independently unfinished children of a checked parent.
        at = copy(block.steps, parent, at)
        continue
      }
      let target = existing.get(block.id)
      // A future date can already have its own meal anchors and tasks.
      if (!target && !parent && block.meal && block.kind === 'heading') {
        target = w.tasks.find((t) => t.place === date && t.kind === 'heading' && t.meal === block.meal)
      }
      if (target) {
        const index = siblings.indexOf(target)
        if (index !== -1) at = index
      } else {
        target = {
          id: uid(),
          copiedFrom: block.id,
          title: block.title,
          note: block.note,
          kind: block.kind,
          done: false,
          steps: [],
        }
        if (block.folded !== undefined) target.folded = block.folded
        if (block.meal && block.kind === 'heading') target.meal = block.meal
        if (parent) parent.steps.splice(at, 0, target)
        else w.tasks.splice(at, 0, { ...target, place: date })
        added++
      }
      if (block.steps.length) copy(block.steps, target)
    }
    return at
  }
  copy(w.tasks.filter((t) => t.place === from))
  return { date, added }
}

// Sum the decimal entries without binary rounding. A parent's entry is its own
// time, never an inferred subtotal of its children. Blank is distinct from zero.
export function sumHours(entries: (string | undefined)[]) {
  const values = entries.filter((x): x is string => !!x)
  if (!values.length) return ''
  const parts = values.map((v) => v.split('.'))
  const digits = parts.reduce((n, [, decimal]) => Math.max(n, decimal?.length ?? 0), 0)
  const total = parts.reduce((sum, [h, d = '']) => sum + BigInt(h + d.padEnd(digits, '0')), 0n)
  if (!digits) return total.toString()
  const s = String(total).padStart(digits + 1, '0')
  return `${s.slice(0, -digits)}.${s.slice(-digits)}`.replace(/0+$/, '').replace(/\.$/, '')
}
export function dayFocus(w: Workspace, day: string) {
  const tasks = w.tasks.filter((t) => t.place === day)
  const logged = [...allBlocks(tasks)].filter((b) => actionable(b) && !!b.hours)
  const other = w.days[day]?.focus
  return { logged, other, total: sumHours([...logged.map((b) => b.hours), other]) }
}
