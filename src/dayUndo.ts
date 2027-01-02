import { isMatrix, type Task, type Workspace } from './workspace.ts'

type Outline = Pick<Workspace, 'tasks' | 'days'>
type Journal = Workspace['days'][string]
export type DayEdit = {
  places: Set<string>
  before: [number, Task][]
  after: string
  journal?: { date: string; before?: Journal; after?: Journal }
}

function byPlace(tasks: Task[]) {
  const groups = new Map<string, Task[]>()
  for (const task of tasks) {
    const rows = groups.get(task.place)
    if (rows) rows.push(task)
    else groups.set(task.place, [task])
  }
  return groups
}

// App.edit clones before each write. Keep only the affected lists (including
// both ends of a move) and their original positions in the interleaved outline.
function difference(old: Outline, next: Outline, date: string): DayEdit | undefined {
  const left = byPlace(old.tasks)
  const right = byPlace(next.tasks)
  const places = new Set([...left.keys(), ...right.keys()])
  for (const place of places)
    if (JSON.stringify(left.get(place)) === JSON.stringify(right.get(place))) places.delete(place)
  const before = old.days[date]
  const after = next.days[date]
  const journal = JSON.stringify(before) === JSON.stringify(after) ? undefined : { date, before, after }
  if (!places.size && !journal) return
  return {
    places,
    before: [...old.tasks.entries()].filter(([, task]) => places.has(task.place)),
    after: JSON.stringify(next.tasks.filter((task) => places.has(task.place))),
    journal,
  }
}

// Keep the displaced rows as the inverse edit. Replaying the original command
// could create different IDs (copies, meal anchors, or moved work records).
function apply(w: Outline, { places, before, after, journal }: DayEdit): DayEdit | undefined {
  const displaced = [...w.tasks.entries()].filter(([, task]) => places.has(task.place))
  if (
    JSON.stringify(displaced.map(([, task]) => task)) !== after ||
    (journal && JSON.stringify(w.days[journal.date]) !== JSON.stringify(journal.after))
  )
    return
  if (places.size) {
    w.tasks = w.tasks.filter((task) => !places.has(task.place))
    for (const [index, task] of before) w.tasks.splice(index, 0, task)
  }
  if (journal) {
    if (journal.before) w.days[journal.date] = journal.before
    else delete w.days[journal.date]
  }
  return {
    places,
    before: displaced,
    after: JSON.stringify(before.map(([, task]) => task)),
    journal: journal && { date: journal.date, before: journal.after, after: journal.before },
  }
}

// Both stacks are consumed from the end. Discarding a move also invalidates
// dependent edits on the other end of the move, even in a shared quadrant.
function visibleHistory(stack: DayEdit[], date?: string) {
  if (!date) return []
  const stale = new Set<string>()
  return stack
    .reverse()
    .filter(({ journal, places }) => {
      const visible = journal ? journal.date === date : places.has(date) || [...places].every(isMatrix)
      if (visible && ![...places].some((place) => stale.has(place))) return true
      for (const place of places) stale.add(place)
      return false
    })
    .reverse()
}

export class DayUndo {
  private stack: DayEdit[] = []
  private future: DayEdit[] = []
  private typing?: { start: Outline; entry?: DayEdit }

  get current() {
    return this.typing?.entry ?? this.stack.at(-1)
  }

  get canRedo() {
    return !this.typing?.entry && this.future.length > 0
  }

  private push(entry: DayEdit) {
    this.future = []
    this.stack.push(entry)
    if (this.stack.length > 20) this.stack.shift()
  }

  // Each focused live editor owns one transaction, including blur formatting,
  // first-use meal anchors and any native text undos back to the original value.
  beginTyping({ tasks, days }: Outline) {
    this.endTyping()
    this.typing = { start: { tasks, days } }
  }

  endTyping() {
    if (this.typing?.entry) this.push(this.typing.entry)
    this.typing = undefined
  }

  record(old: Outline, next: Outline, date: string) {
    const entry = difference(this.typing?.start ?? old, next, date)
    if (this.typing) this.typing.entry = entry
    else if (entry) this.push(entry)
    return entry
  }

  // The matrix follows the user across dates. Rollover belongs to the date
  // receiving the copies, not the previous day's unchanged outline.
  navigate(date?: string) {
    this.endTyping()
    this.stack = visibleHistory(this.stack, date)
    this.future = visibleHistory(this.future, date)
  }

  // A toast can undo a move after a note edit or even after navigation. Only
  // an edit still in this view's history can become a redo in this view.
  restore(w: Outline, entry: DayEdit) {
    this.endTyping()
    const inverse = apply(w, entry)
    if (!inverse) {
      if (entry === this.current) this.navigate()
      return false
    }
    const index = this.stack.indexOf(entry)
    if (index >= 0) {
      this.stack.splice(index, 1)
      this.future.push(inverse)
    }
    return true
  }

  redo(w: Outline) {
    this.endTyping()
    const entry = this.future.at(-1)
    if (!entry) return false
    const inverse = apply(w, entry)
    if (!inverse) {
      this.future = []
      return false
    }
    this.future.pop()
    this.stack.push(inverse)
    return true
  }
}
