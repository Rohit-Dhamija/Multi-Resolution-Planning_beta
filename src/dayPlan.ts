import { shiftDay, validDay } from './calendar.ts'
import {
  actionable,
  allBlocks,
  isMatrix,
  journalDay,
  makeBlock,
  makeTask,
  preserveParentEntry,
  uid,
  type Block,
  type Workspace,
} from './workspace.ts'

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

// Numeric entries are decimal strings: a positive fraction must never round down to zero.
export const hasHours = (item: Block) => /[1-9]/.test(item.hours ?? '')
const carriesForward = (b: Block) => !actionable(b) || !b.done
export function hasPendingWork(b: Block): boolean {
  return !b.moved && (carriesForward(b) || b.steps.some(hasPendingWork))
}
export type Target = { place: string; parent?: string; before?: string; keepParent?: boolean }
export type Position = {
  item: Block
  place: string
  parent?: Block
  siblings: Block[]
  index: number
  historical?: boolean
}

export function locate(w: Workspace, id: string): Position | undefined {
  function visit(items: Block[], place: string, parent: Block, historical = false): Position | undefined {
    for (const [index, item] of items.entries()) {
      const past = historical || !!item.moved
      if (item.id === id) return { item, place, parent, siblings: items, index, historical: past }
      const match = visit(item.steps, place, item, past)
      if (match) return match
    }
  }
  for (const root of w.tasks) {
    if (root.id === id) {
      const siblings = w.tasks.filter((x) => x.place === root.place)
      return {
        item: root,
        place: root.place,
        siblings,
        index: siblings.indexOf(root),
        historical: root.moved,
      }
    }
    const child = visit(root.steps, root.place, root, root.moved)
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
  return p
}
export function deleteBlock(w: Workspace, id: string) {
  const removed = remove(w, id)
  // A date deliberately cleared by the user is not a new day.
  if (removed && !isMatrix(removed.place) && !w.tasks.some((t) => t.place === removed.place))
    journalDay(w, removed.place)
}

// Use the rendered siblings: a filtered-out matrix task is never an indent target.
export function indentParent(siblings: Block[], index: number) {
  for (let i = index - 1; i >= 0; i--) {
    const candidate = siblings[i]
    if (candidate.meal) break
    if (actionable(candidate) && !candidate.moved) return candidate.id
  }
}

export function reorderTask(w: Workspace, id: string, direction: -1 | 1, visibleIds: string[]): boolean {
  const p = locate(w, id)
  if (!p || p.historical || p.item.meal || !actionable(p.item)) return false
  const index = visibleIds.indexOf(id)
  const target = visibleIds[index + direction]
  if (index < 0 || !target) return false

  for (let i = p.index + direction; p.siblings[i]; i += direction) {
    const sibling = p.siblings[i]
    if (sibling.moved || sibling.meal || !actionable(sibling)) return false
    if (sibling.id === target) {
      // Root siblings are a filtered view. Swap in the backing array, leaving hidden rows in their slots.
      const rows: Block[] = p.parent?.steps ?? w.tasks
      const from = rows.indexOf(p.item)
      const to = rows.indexOf(sibling)
      rows[from] = sibling
      rows[to] = p.item
      return true
    }
    // Only completed matrix roots can be missing between adjacent rendered siblings.
    if (p.parent || !isMatrix(p.place) || hasPendingWork(sibling)) return false
  }
  return false
}

function destination(w: Workspace, to: Target) {
  if (!isMatrix(to.place) && !validDay(to.place)) throw Error('Choose a valid date or quadrant.')
  if (!to.parent) return
  const p = locate(w, to.parent)
  if (!p || p.place !== to.place) throw Error('That parent has moved. Try again.')
  if (p.historical) throw Error('Choose a current task, not a past work record.')
  return p.item
}
export function insert(w: Workspace, item: Block, to: Target) {
  const parent = destination(w, to)
  if (parent) {
    preserveParentEntry(parent)
    if (!to.keepParent) {
      parent.folded = false
      if (parent.kind === 'task') parent.kind = 'toggle'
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

// Unlike rollover, a duplicate keeps completion and time entries, but not history or provenance.
export function duplicateTask(w: Workspace, id: string) {
  const p = locate(w, id)
  if (!p || p.historical || !actionable(p.item)) return
  function copy(item: Block): Block {
    const fresh = makeBlock(item.title, item.kind)
    fresh.title = item.title // Imported titles may include whitespace that makeBlock trims.
    fresh.done = item.done
    fresh.note = item.note
    if (item.folded !== undefined) fresh.folded = item.folded
    if (item.hours !== undefined) fresh.hours = item.hours
    if (item.parallel !== undefined) fresh.parallel = item.parallel
    fresh.steps = item.steps.filter((step) => !step.moved).map(copy)
    return fresh
  }
  const task = copy(p.item)
  insert(w, task, originalPosition(p))
  return task.id
}

export function splitTask(w: Workspace, id: string, title: string, caret: number): string | undefined {
  if (!Number.isInteger(caret) || caret <= 0 || caret >= title.length) return
  // selectionStart counts UTF-16 units; don't split a surrogate pair.
  if (title.codePointAt(caret - 1)! > 0xffff) return
  const first = title.slice(0, caret).trim()
  const second = title.slice(caret).trim()
  if (!first || !second) return
  const p = locate(w, id)
  if (!p || p.historical || p.item.meal || !actionable(p.item)) return
  const sibling = makeBlock(second)
  insert(w, sibling, originalPosition(p))
  p.item.title = first
  return sibling.id
}

// A continuation is fresh work, not a second copy of the original date's time log.
function continuation(block: Block): Block {
  return {
    id: uid(),
    copiedFrom: block.id,
    title: block.title,
    note: block.note,
    kind: block.kind,
    done: false,
    steps: [],
    ...(block.folded !== undefined && { folded: block.folded }),
    ...(block.meal && block.kind === 'heading' && { meal: block.meal }),
  }
}

function unfinished(block: Block, continued: Set<string>): Block[] {
  if (block.moved) return []
  const children = block.steps.flatMap((child) => unfinished(child, continued))
  return carriesForward(block) && !continued.has(block.id)
    ? [{ ...continuation(block), steps: children }]
    : children
}

export function move(w: Workspace, id: string, to: Target) {
  const p = locate(w, id)
  if (!p || to.before === id) return
  destination(w, to)
  if (p.historical) throw Error('This is a past work record.')
  const branch = [...allBlocks([p.item])]
  if (to.parent && branch.some((b) => b.id === to.parent))
    throw Error('A task cannot be nested inside itself.')
  const across = to.place !== p.place && !isMatrix(p.place)
  const keepRecord = branch.some((b) => hasHours(b) || b.parallel || b.moved)
  const mixed = branch.some((b) => actionable(b) && b.done) && hasPendingWork(p.item)
  if (across && (keepRecord || mixed)) {
    const continued = new Set<string>()
    for (const b of allBlocks(w.tasks)) if (b.copiedFrom) continued.add(b.copiedFrom)
    const pending = unfinished(p.item, continued)
    if (!pending.length)
      throw Error(
        hasPendingWork(p.item)
          ? 'This work was already carried forward. Move the existing copy instead.'
          : 'No unfinished work to move. Logged time stays on this date.',
      )
    p.item.moved = true
    // Keep promoted siblings together even if inserting the first one creates meal anchors.
    let target = to
    for (const next of pending.reverse()) {
      insert(w, next, target)
      target = { ...to, before: next.id }
    }
    return 'continued'
  }
  const item = { ...p.item }
  if ('place' in item) delete item.place
  if (across) for (const b of allBlocks([item])) delete b.hours
  remove(w, id)
  insert(w, item, to)
  return 'moved'
}

// Match by identity instead of title, even when a copy has since been rescheduled.
export function planNextDay(w: Workspace, from: string) {
  const date = shiftDay(from, 1)
  if (!validDay(from) || !validDay(date)) throw Error('There is no next date in this calendar.')
  const existing = new Map<string, Block | null>()
  function index(block: Block, available: boolean) {
    const live = available && !block.moved
    if (block.copiedFrom) existing.set(block.copiedFrom, live ? block : null)
    for (const child of block.steps) index(child, live)
  }
  for (const task of w.tasks) index(task, task.place === date)
  let added = 0
  function copy(items: Block[], parent?: Block, before?: number): number {
    const siblings: Block[] = parent?.steps ?? w.tasks
    let at = before ?? siblings.length
    // Walk backwards so the next copied sibling anchors a new task in its original section.
    for (let i = items.length - 1; i >= 0; i--) {
      const block = items[i]
      if (block.moved) continue
      if (!carriesForward(block)) {
        at = copy(block.steps, parent, at)
        continue
      }
      let target = existing.get(block.id)
      if (target === null) {
        // The copy was rescheduled. Only bring across children added since that move.
        at = copy(block.steps, parent, at)
        continue
      }
      if (!target && !parent && block.meal && block.kind === 'heading') {
        target = w.tasks.find((t) => t.place === date && t.kind === 'heading' && t.meal === block.meal)
      }
      if (target) {
        const index = siblings.indexOf(target)
        if (index !== -1) at = index
      } else {
        target = continuation(block)
        if (parent) {
          const size = parent.steps.length
          preserveParentEntry(parent)
          at += parent.steps.length - size
          parent.steps.splice(at, 0, target)
        } else w.tasks.splice(at, 0, { ...target, place: date })
        added++
      }
      if (block.steps.length) copy(block.steps, target)
    }
    return at
  }
  copy(w.tasks.filter((t) => t.place === from))
  return { date, added }
}

// Exact decimal arithmetic, including a distinction between blank and explicit zero.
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

// Live entries are always leaves. Legacy frozen reviews can also contain independent
// parent entries. Derived subtotals are never stored or included in this list.
export function loggedTasks(items: Block[]) {
  return [...allBlocks(items)].filter((b) => actionable(b) && !b.parallel && !!b.hours)
}
export function subtotal(item: Block) {
  return sumHours(loggedTasks(item.steps).map((b) => b.hours))
}
export function taskTimeSummary(item: Block): string {
  const total = subtotal(item)
  if (total) return `${total} h`
  for (const child of allBlocks(item.steps)) if (actionable(child) && child.parallel) return 'Parallel'
  return '– h'
}
export function dayFocus(w: Workspace, day: string) {
  const logged = loggedTasks(w.tasks.filter((t) => t.place === day))
  const other = w.days[day]?.focus
  return { logged, other, total: sumHours([...logged.map((b) => b.hours), other]) }
}
