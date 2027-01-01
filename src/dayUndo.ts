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

export class DayUndo {
  private stack: DayEdit[] = []
  private typing?: { start: Outline; entry?: DayEdit }

  get current() {
    return this.typing?.entry ?? this.stack.at(-1)
  }

  private push(entry: DayEdit) {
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
    if (!date) {
      this.stack = []
      return
    }
    // If a discarded move touched the matrix, earlier edits to that quadrant
    // depend on the move being undone first. Don't offer stale undo actions.
    const stale = new Set<string>()
    this.stack = this.stack
      .reverse()
      .filter(({ journal, places }) => {
        const visible = journal ? journal.date === date : places.has(date) || [...places].every(isMatrix)
        if (visible && ![...places].some((place) => stale.has(place))) return true
        for (const place of places) stale.add(place)
        return false
      })
      .reverse()
  }

  // The move toast can outlive navigation and can be used after a note edit.
  // Never replace a list or journal entry which no longer matches the edit.
  restore(w: Outline, entry: DayEdit) {
    const { places, before, after, journal } = entry
    if (
      JSON.stringify(w.tasks.filter((task) => places.has(task.place))) !== after ||
      (journal && JSON.stringify(w.days[journal.date]) !== JSON.stringify(journal.after))
    ) {
      if (entry === this.current) this.navigate()
      return false
    }
    if (places.size) {
      w.tasks = w.tasks.filter((task) => !places.has(task.place))
      for (const [index, task] of before) w.tasks.splice(index, 0, task)
    }
    if (journal) {
      if (journal.before) w.days[journal.date] = journal.before
      else delete w.days[journal.date]
    }
    this.endTyping()
    this.stack = this.stack.filter((edit) => edit !== entry)
    return true
  }
}
