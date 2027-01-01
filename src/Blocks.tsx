import {
  Fragment,
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react'
import {
  ArrowDown,
  ArrowUp,
  CalendarPlus2,
  ChevronDown,
  Ellipsis,
  GripVertical,
  IndentDecrease,
  IndentIncrease,
  Moon,
  Plus,
  Sun,
  Trash2,
  Triangle,
  X,
} from 'lucide-react'
import { longDate, validDay } from './calendar.ts'
import {
  hasHours,
  beginDay,
  deleteBlock,
  duplicateTask,
  freshDay,
  hasPendingWork,
  indentParent,
  insert,
  locate,
  move,
  originalPosition,
  subtotal,
  type Target,
} from './dayPlan.ts'
import {
  actionable,
  isMatrix,
  makeBlock,
  matrixLabels,
  quadrants,
  preserveParentEntry,
  validHours,
  type Block,
  type Task,
  type Workspace,
} from './workspace.ts'
import { Confirm, ErrorLine, IconButton, LabeledDate, Modal, Submit, usePlanner, type Close } from './ui.tsx'
import { message } from './portable.ts'

const names = { task: 'task', toggle: 'task', heading: 'heading', note: 'text' }
const mealIcons = { lunch: <Sun />, dinner: <Moon /> }
const dragType = 'application/x-planning-task'
type InsertTarget = Target & { preview?: Task[] }
export type EditorState =
  { id: string; preview?: Task[] } | { target: InsertTarget; title: string; onAdded?: () => void }
type Open = (state: EditorState) => void

// A preview supplies real insertion positions, but becomes part of the day only on save or drop.
function commitMeals(w: Workspace, preview?: Task[]) {
  if (preview && freshDay(w, preview[0].place)) w.tasks.push(...structuredClone(preview))
}

export function HoursInput({
  name,
  value = '',
  change,
  unit = true,
}: {
  unit?: boolean
  name: string
  value?: string
  change: (entry: string) => void
}) {
  const [draft, setDraft] = useState(value)
  const valid = validHours(draft)
  const original = useRef(value)
  const editing = useRef(false)
  useEffect(() => {
    if (!editing.current) setDraft(value)
  }, [value])
  return (
    <label
      className={`hours-input ${draft !== '' ? 'entered' : ''}`}
      title={valid ? 'Actual deep work hours' : 'Enter a decimal from 0 to 24'}
    >
      <input
        inputMode="decimal"
        aria-label={name}
        aria-invalid={!valid}
        placeholder="–"
        value={draft}
        onFocus={(e) => {
          editing.current = true
          original.current = value
          e.currentTarget.select()
        }}
        onChange={(e) => {
          const s = e.target.value.trim().replace(',', '.').replace(/^\./, '0.')
          setDraft(s)
          // Don't leave a partial entry (the 2 in 25) in the saved total.
          const entry = validHours(s) ? s : original.current
          if (entry !== value) change(entry)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur()
        }}
        onBlur={() => {
          editing.current = false
          setDraft(value)
          if (value.endsWith('.')) change(value.slice(0, -1))
        }}
      />
      {unit && <small>h</small>}
      {!valid && <span role="alert">0–24 h</span>}
    </label>
  )
}

function TaskTime({ item, change }: { item: Block; change: (fn: (b: Block) => void) => void }) {
  const [confirm, setConfirm] = useState(false)
  if (item.steps.length) {
    const total = subtotal(item)
    return (
      <span className="task-subtotal" title="Sum of subtask hours">
        {total || '–'} h
      </span>
    )
  }
  function mode(parallel: boolean) {
    change((b) => {
      if (parallel) {
        delete b.hours
        b.parallel = true
      } else delete b.parallel
    })
    setConfirm(false)
  }
  return (
    <div className={`task-time ${item.parallel ? 'parallel' : ''}`}>
      {!item.parallel && (
        <HoursInput
          unit={false}
          name={`Deep work hours for ${item.title}`}
          value={item.hours}
          change={(value) =>
            change((b) => {
              if (value) b.hours = value
              else delete b.hours
            })
          }
        />
      )}
      <label className="time-mode" title="Hours or Parallel (not counted)">
        {item.parallel ? 'Parallel' : 'h'}
        <ChevronDown />
        <select
          aria-label={`Time mode for ${item.title}`}
          value={item.parallel ? 'parallel' : 'hours'}
          onChange={(e) => {
            const parallel = e.target.value === 'parallel'
            if (parallel && hasHours(item)) setConfirm(true)
            else mode(parallel)
          }}
        >
          <option value="hours">Hours</option>
          <option value="parallel">Parallel</option>
        </select>
      </label>
      {confirm && (
        <Confirm
          title="Switch to Parallel?"
          detail={`This removes ${item.hours} h from this task and the day’s total. Parallel work isn’t counted as deep work.`}
          action="Switch to Parallel"
          confirm={() => mode(true)}
          close={() => setConfirm(false)}
        />
      )}
    </div>
  )
}

function ConfirmDelete({ item, confirm, close }: { item: Block; confirm: () => void } & Close) {
  return (
    <Confirm
      title="Delete this block?"
      detail={`“${item.title}” will be removed with its nested content and any logged hours.`}
      action="Delete"
      close={close}
      confirm={confirm}
    />
  )
}

export function BlockEditor({
  state,
  showCompletedMatrix,
  close,
}: { state: EditorState; showCompletedMatrix: boolean } & Close) {
  const { data, edit, date } = usePlanner()
  const applyMove = useMoveEdit()
  const preview = 'id' in state ? state.preview : state.target.preview
  const current = 'id' in state ? locate(preview ? { ...data, tasks: preview } : data, state.id) : undefined
  const target = 'target' in state ? state.target : originalPosition(current!)
  const [item, setItem] = useState(() =>
    'title' in state ? makeBlock(state.title) : structuredClone(current!.item),
  )
  const [where, setWhere] = useState<string>(isMatrix(target.place) ? target.place : 'day')
  const [when, setWhen] = useState(validDay(target.place) ? target.place : date)
  const [confirm, setConfirm] = useState(false)
  const [error, setError] = useState('')
  const [extra, setExtra] = useState<Block[]>([])
  const childRef = useRef<HTMLDivElement>(null)
  const to = where === 'day' ? when : where
  const checkable = actionable(item)
  function addStep() {
    setExtra([...extra, makeBlock('')])
    requestAnimationFrame(() =>
      childRef.current?.querySelector<HTMLInputElement>('.step:last-child input[type=text]')?.focus(),
    )
  }
  function save(position?: Target) {
    if (!item.title.trim()) return
    if (!validDay(to) && !isMatrix(to)) {
      setError('Choose a date for this block.')
      return
    }
    const children = extra.filter((b) => b.title.trim()).map((b) => ({ ...b, title: b.title.trim() }))
    const next = {
      ...item,
      done: checkable && item.done,
      title: item.title.trim(),
      steps: [...item.steps, ...children],
    }
    if (children.length) {
      preserveParentEntry(next, current?.item.title)
      next.folded = false
      if (next.kind === 'task') next.kind = 'toggle'
    }
    try {
      const apply = (w: Workspace) => {
        if (current || to === target.place) commitMeals(w, preview)
        if (!current) insert(w, next, to === target.place ? target : { place: to })
        else {
          const updated = locate(w, item.id)!.item
          if (children.length) {
            delete updated.hours
            delete updated.parallel
          }
          Object.assign(updated, next)
          if (position) return move(w, item.id, position)
          if (to !== target.place) return move(w, item.id, { place: to })
        }
      }
      if (current && (position || to !== target.place)) applyMove(apply, to)
      else edit(apply)
      if ('onAdded' in state) state.onAdded?.()
      close()
    } catch (e) {
      setError(message(e))
    }
  }
  if (confirm)
    return (
      <ConfirmDelete
        item={item}
        close={() => setConfirm(false)}
        confirm={() => {
          edit((w) => {
            commitMeals(w, preview)
            deleteBlock(w, item.id)
          })
          close()
        }}
      />
    )
  const parent = current?.parent && locate(data, current.parent.id)
  // Reorder and indent against the same rows that are visible in the quadrant.
  const filterDone = !parent && isMatrix(target.place) && !showCompletedMatrix
  const siblings = current ? (filterDone ? current.siblings.filter(hasPendingWork) : current.siblings) : []
  const index = current ? siblings.indexOf(current.item) : 0
  return (
    <Modal title={`${current ? 'Edit' : 'Add'} ${names[item.kind]}`} close={close}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          save()
        }}
      >
        <label>
          {item.kind === 'heading' ? 'Section name' : item.kind === 'note' ? 'Text' : 'Task'}
          <input
            data-first
            required
            value={item.title}
            placeholder={item.kind === 'heading' ? 'Lunch, evening, errands…' : 'Enter a title'}
            onChange={(e) => setItem({ ...item, title: e.target.value })}
          />
        </label>
        <label>
          Notes
          <textarea
            value={item.note}
            rows={3}
            placeholder="Keep details with this block…"
            onChange={(e) => setItem({ ...item, note: e.target.value })}
          />
        </label>
        {checkable && (
          <div ref={childRef} className="steps">
            <div className="inline-title">
              <span>{item.steps.length ? `${item.steps.length} nested · edit in outline` : 'Steps'}</span>
              <button type="button" className="link" onClick={addStep}>
                <Plus />
                Add a step
              </button>
            </div>
            {extra.map((s, i) => (
              <div className="step" key={s.id}>
                <input
                  type="checkbox"
                  aria-label={`Step ${i + 1} complete`}
                  checked={s.done}
                  onChange={() => setExtra(extra.map((b) => (b === s ? { ...b, done: !s.done } : b)))}
                />
                <input
                  type="text"
                  aria-label={`Step ${i + 1}`}
                  value={s.title}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      addStep()
                    }
                  }}
                  onChange={(e) =>
                    setExtra(extra.map((b) => (b === s ? { ...b, title: e.target.value } : b)))
                  }
                />
                <IconButton name="Remove step" onClick={() => setExtra(extra.filter((b) => b !== s))}>
                  <X />
                </IconButton>
              </div>
            ))}
          </div>
        )}
        <div className="field-pair">
          <label>
            Keep in
            <select value={where} onChange={(e) => setWhere(e.target.value)}>
              <option value="day">Day plan</option>
              {quadrants.map((q) => (
                <option key={q} value={q}>
                  {matrixLabels[q]}
                </option>
              ))}
            </select>
          </label>
          {where === 'day' && <LabeledDate date={when} onChange={setWhen} />}
        </div>
        {current && to === target.place && (siblings.length > 1 || parent) && (
          <div className="move-buttons">
            <span>Save and move</span>
            <IconButton
              name="Up"
              disabled={!index}
              onClick={() => save({ ...target, before: siblings[index - 1].id })}
            >
              <ArrowUp />
            </IconButton>
            <IconButton
              name="Down"
              disabled={index === siblings.length - 1}
              onClick={() => save({ ...target, before: siblings[index + 2]?.id })}
            >
              <ArrowDown />
            </IconButton>
            <IconButton
              name="Indent"
              disabled={!index}
              onClick={() => save({ place: to, parent: siblings[index - 1].id })}
            >
              <IndentIncrease />
            </IconButton>
            <IconButton name="Outdent" disabled={!parent} onClick={() => save(originalPosition(parent!))}>
              <IndentDecrease />
            </IconButton>
          </div>
        )}
        <ErrorLine error={error} />
        <Submit
          close={close}
          label={current ? 'Save changes' : `Add ${names[item.kind]}`}
          disabled={!item.title.trim()}
          extra={
            current && (
              <button className="link delete" type="button" onClick={() => setConfirm(true)}>
                <Trash2 />
                Delete
              </button>
            )
          }
        />
      </form>
    </Modal>
  )
}

function useMoveEdit() {
  const { edit, notify } = usePlanner()
  return (apply: (w: Workspace) => ReturnType<typeof move>, place: string) => {
    let description = ''
    const entry = edit((w) => {
      const result = apply(w)
      if (!result) return
      const target = isMatrix(place) ? matrixLabels[place] : longDate(place)
      description =
        result === 'continued'
          ? `Moved unfinished work to ${target}. Past work stayed on the original day.`
          : `Moved to ${target}`
    })
    if (description) notify(description, entry)
  }
}

function useMove() {
  const { notify } = usePlanner()
  const applyMove = useMoveEdit()
  return (id: string, to: InsertTarget) => {
    try {
      applyMove((w) => {
        commitMeals(w, to.preview)
        return move(w, id, to)
      }, to.place)
    } catch (e) {
      notify(message(e))
    }
  }
}

function Composer({ target, autoOpen }: { target: Target; autoOpen?: boolean }) {
  const { edit } = usePlanner()
  const [text, setText] = useState('')
  const [active, setActive] = useState(!!autoOpen)
  const input = useRef<HTMLInputElement>(null)
  const child = !!target.parent
  const idle = child && !active
  const hint = child ? 'Add subtask' : 'Add task'
  function add() {
    if (idle) {
      setActive(true)
      return
    }
    const label = text.trim()
    if (label) {
      edit((w) => insert(w, makeBlock(label), target))
      setText('')
    }
    input.current?.focus()
  }
  return (
    <form
      className={`quick ${text.trim() ? 'ready' : ''}`}
      onBlur={(e) => {
        if (child && !text && !e.currentTarget.contains(e.relatedTarget)) setActive(false)
      }}
      onSubmit={(e) => {
        e.preventDefault()
        add()
      }}
    >
      <button
        type="submit"
        className="icon"
        aria-label={idle ? hint : 'Save new task'}
        title={idle ? hint : 'Add'}
      >
        <Plus />
      </button>
      {!idle && (
        <input
          ref={input}
          autoFocus={child}
          placeholder={hint}
          value={text}
          aria-label={!child && isMatrix(target.place) ? `Add to ${matrixLabels[target.place]}` : hint}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Escape') return
            setText('')
            if (child) {
              setActive(false)
              e.currentTarget.form?.querySelector('button')?.focus()
            }
          }}
        />
      )}
    </form>
  )
}

// Selection belongs to the outline, not an individual row: indent remounts that row under its new parent.
const TaskSelection = createContext<{ id?: string; select: (id?: string) => void; leave: () => void } | null>(
  null,
)

function restoreFocus(place: string, ...ids: (string | undefined)[]) {
  requestAnimationFrame(() => {
    if (document.activeElement !== document.body || document.querySelector('dialog[open], .timer-docked'))
      return
    for (const id of ids) {
      if (!id) continue
      const title = document.querySelector<HTMLButtonElement>(
        `[data-block-id="${id}"] > .task-line > button.task-label`,
      )
      if (title) return title.focus()
    }
    const fallback = isMatrix(place)
      ? `.quadrant.${place} > .block-list > .quick input`
      : '.plan-card .meal-slot'
    document.querySelector<HTMLElement>(fallback)?.focus()
  })
}

function Row({
  siblings,
  index,
  place,
  parent,
  open,
  depth,
  historical,
}: {
  historical: boolean
  siblings: Block[]
  index: number
  place: string
  parent?: string
  open: Open
  depth: number
}) {
  const { edit, date } = usePlanner()
  const item = siblings[index]
  const before = siblings[index + 1]?.id
  const { id, select, leave } = useContext(TaskSelection)!
  const selectable = actionable(item) && !historical
  const selected = selectable && id === item.id
  const [confirm, setConfirm] = useState(false)
  const [typing, setTyping] = useState(false)
  const [title, setTitle] = useState(item.title)
  const [spot, dropSpot] = useState<'' | 'before' | 'inside' | 'after'>('')
  const moved = useMove()
  const matrix = isMatrix(place)
  const meal = !parent && !matrix && item.kind === 'heading' && item.meal
  const [adding, setAdding] = useState(false)
  const filled = !!(item.steps.length || item.note)
  const expanded = filled ? !item.folded : adding
  function change(fn: (b: Block) => void) {
    edit((w) => fn(locate(w, item.id)!.item))
  }
  function erase() {
    select()
    edit((w) => deleteBlock(w, item.id))
    restoreFocus(place, before, siblings[index - 1]?.id, parent)
  }
  function shortcut(e: KeyboardEvent<HTMLButtonElement>) {
    if (e.repeat && e.key === 'Enter') e.preventDefault()
    if (
      !selected ||
      e.defaultPrevented ||
      e.nativeEvent.isComposing ||
      e.altKey ||
      e.shiftKey ||
      document.activeElement !== e.currentTarget ||
      document.querySelector('dialog[open], .timer-docked')
    )
      return
    if (e.ctrlKey || e.metaKey) {
      if (e.key.toLowerCase() !== 'd') return
      e.preventDefault()
      if (e.repeat) return
      let copy: string | undefined
      edit((w) => {
        copy = duplicateTask(w, item.id)
      })
      select(copy)
    } else if (e.key === 'Escape') {
      select()
    } else if (e.key === 'Tab') {
      const target = indentParent(siblings, index)
      if (!target || e.repeat) return
      e.preventDefault()
      edit((w) => move(w, item.id, { place, parent: target }))
    } else if (e.key === 'Delete') {
      e.preventDefault()
      if (e.repeat) return
      if (item.steps.length || item.hours || item.parallel) setConfirm(true)
      else erase()
    }
  }
  function toggle() {
    if (!filled) {
      setAdding(!adding)
      return
    }
    setAdding(false)
    change((b) => {
      b.folded = expanded
    })
  }
  function dropTarget(e: DragEvent) {
    const r = e.currentTarget.getBoundingClientRect()
    const ratio = (e.clientY - r.top) / r.height
    if (historical) return ratio < 0.5 ? 'before' : 'after'
    if (ratio < 0.3) return 'before'
    if (ratio > 0.7) return 'after'
    return 'inside'
  }
  function rename() {
    const text = title.trim()
    if (text && text !== item.title) change((b) => (b.title = text))
    setTyping(false)
  }
  return (
    <div
      className={`task block-${actionable(item) ? (item.steps.length ? 'toggle' : 'task') : item.kind} ${item.done ? 'done' : ''} ${meal ? 'meal-anchor' : ''}`}
      data-block-id={item.id}
    >
      <div
        className={`task-line${selected ? ' selected' : ''}${spot ? ' drop-' + spot : ''}`}
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes(dragType)) {
            e.preventDefault()
            e.stopPropagation()
            dropSpot(dropTarget(e))
          }
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node)) dropSpot('')
        }}
        onDrop={(e) => {
          const id = e.dataTransfer.getData(dragType)
          if (!id) return
          e.stopPropagation()
          e.preventDefault()
          dropSpot('')
          const position = dropTarget(e)
          if (id !== item.id)
            moved(
              id,
              position === 'inside'
                ? { place, parent: item.id }
                : { place, parent, before: position === 'before' ? item.id : before },
            )
        }}
      >
        {!historical && (
          <span
            className="grip"
            draggable
            title="Drag to move or nest"
            onDragStart={(e) => {
              e.dataTransfer.effectAllowed = 'move'
              e.dataTransfer.setData(dragType, item.id)
              e.dataTransfer.setDragImage(e.currentTarget.parentElement!, 12, 12)
            }}
          >
            <GripVertical />
          </span>
        )}
        {(filled || (actionable(item) && !historical)) && (
          <button
            type="button"
            title={expanded ? 'Collapse' : filled ? 'Expand' : 'Add a subtask'}
            aria-label={
              expanded
                ? `Collapse ${item.title}`
                : filled
                  ? `Expand ${item.title}`
                  : `Add subtask to ${item.title}`
            }
            aria-expanded={expanded}
            onClick={toggle}
            className={`icon twist ${item.steps.length ? '' : 'empty'}`}
          >
            <Triangle />
          </button>
        )}
        {actionable(item) && !historical && (
          <input
            type="checkbox"
            aria-label={item.title}
            checked={item.done}
            onChange={() =>
              change((b) => {
                b.done = !b.done
              })
            }
          />
        )}
        {meal && mealIcons[meal]}
        {historical ? (
          <span className="task-label">{item.title}</span>
        ) : typing ? (
          <input
            autoFocus
            className="rename-inline"
            aria-label="Edit block title"
            value={title}
            onBlur={rename}
            onFocus={(e) => e.target.select()}
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || (e.key !== 'Enter' && e.key !== 'Escape')) return
              e.preventDefault()
              if (e.key === 'Enter') e.currentTarget.blur()
              else setTyping(false)
              restoreFocus(place, item.id)
            }}
          />
        ) : (
          <button
            className="task-label"
            title={selectable && !selected ? 'Select task' : 'Click to edit text'}
            aria-pressed={selectable ? selected : undefined}
            aria-describedby={selected ? `shortcuts-${item.id}` : undefined}
            autoFocus={selected}
            onBlur={selected ? leave : undefined}
            onKeyDown={selectable ? shortcut : undefined}
            onClick={(e) => {
              if (selectable && !selected) {
                e.currentTarget.focus()
                select(item.id)
                return
              }
              select()
              setTitle(item.title)
              setTyping(true)
            }}
          >
            {item.title}
          </button>
        )}
        {item.moved && <small className="moved-label">Moved</small>}
        {actionable(item) && !matrix && <TaskTime item={item} change={change} />}
        {!historical && (
          <div className="item-tools">
            {matrix && hasPendingWork(item) && (
              <IconButton
                className="schedule-task"
                name={`Move to day plan · ${longDate(date)}`}
                onClick={() => moved(item.id, { place: date })}
              >
                <CalendarPlus2 />
              </IconButton>
            )}
            {item.kind === 'heading' && !meal && (
              <IconButton
                name={`Add task after ${item.title}`}
                onClick={() => open({ target: { place, parent, before }, title: '' })}
              >
                <Plus />
              </IconButton>
            )}
            <IconButton name={`Edit ${item.title}`} onClick={() => open({ id: item.id })}>
              <Ellipsis />
            </IconButton>
          </div>
        )}
      </div>
      {selected && (
        <small id={`shortcuts-${item.id}`} className="task-shortcuts no-print" role="status">
          Tab to indent · {/Mac/.test(navigator.platform) ? '⌘D' : 'Ctrl+D'} to duplicate · Delete to remove
        </small>
      )}
      {confirm && (
        <ConfirmDelete
          item={item}
          confirm={erase}
          close={() => {
            setConfirm(false)
            restoreFocus(place, item.id)
          }}
        />
      )}
      {expanded && (
        <div className={`task-details ${depth > 3 ? 'deep' : ''}`}>
          {item.note && <p className="task-note">{item.note}</p>}
          <Outline
            items={item.steps}
            target={{ place, parent: item.id }}
            open={open}
            depth={depth + 1}
            autoOpen={adding}
            historical={historical}
          />
        </div>
      )}
    </div>
  )
}

function useDrop(target: InsertTarget) {
  const moved = useMove()
  const [active, setActive] = useState(false)
  return {
    highlight: active ? ' drop-ready' : '',
    events: {
      onDragOver(e: DragEvent) {
        if (!e.dataTransfer.types.includes(dragType)) return
        e.preventDefault()
        e.stopPropagation()
        setActive(true)
      },
      onDragLeave(e: DragEvent) {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) setActive(false)
      },
      onDropCapture: () => setActive(false),
      onDragEnd: () => setActive(false),
      onDrop(e: DragEvent) {
        const id = e.dataTransfer.getData(dragType)
        if (!id) return
        e.preventDefault()
        e.stopPropagation()
        moved(id, target)
      },
    },
  }
}

function MealSlot({
  target,
  after,
  before,
  open,
}: {
  target: InsertTarget
  after?: string
  before?: string
  open: Open
}) {
  const drop = useDrop(target)
  const position = after ? `after ${after}` : before ? `before ${before}` : ''
  const hint = after && before ? `between ${after} and ${before}` : position
  return (
    <button
      type="button"
      className={`meal-slot no-print${drop.highlight}`}
      aria-label={position ? `Add task ${position}` : 'Add task'}
      title={hint ? `Add or drop a task ${hint}` : 'Add or drop a task'}
      onClick={() => open({ target, title: '' })}
      {...drop.events}
    >
      <Plus />
    </button>
  )
}

type ListProps = {
  items: Block[]
  target: Target
  open: Open
  empty?: ReactNode
}

export function BlockList(props: ListProps) {
  const [id, select] = useState<string>()
  function leave() {
    const clear = () => select((current) => (current === id ? undefined : current))
    // A pointer press blurs the title before the click. Removing the hint then
    // would move the next row out from under the pointer and swallow the click.
    if (!document.documentElement.matches(':active')) return clear()
    const controller = new AbortController()
    const release = () => {
      controller.abort()
      clear()
    }
    for (const event of ['mouseup', 'dragstart', 'pointercancel', 'blur'])
      window.addEventListener(event, release, { signal: controller.signal })
  }
  return (
    <TaskSelection.Provider value={{ id, select, leave }}>
      <Outline {...props} />
    </TaskSelection.Provider>
  )
}

function Outline({
  items,
  target,
  open,
  depth = 0,
  historical = false,
  autoOpen,
  empty,
}: ListProps & {
  depth?: number
  historical?: boolean
  autoOpen?: boolean
}) {
  const { data } = usePlanner()
  const drop = useDrop(target)
  const day = !target.parent && !isMatrix(target.place)
  const preview = useMemo(() => {
    if (!day || items.length || !freshDay(data, target.place)) return
    const draft: Workspace = { ...data, tasks: [] }
    beginDay(draft, target.place)
    return draft.tasks
  }, [day, data, items.length, target.place])
  const rows = preview ?? items
  const meals = day ? rows.filter((row) => row.kind === 'heading' && row.meal) : []
  return (
    <div className={`block-list${drop.highlight}`} {...drop.events}>
      <div className={`task-list${preview ? ' meal-preview no-print' : ''}`}>
        {rows.map((item, i) => {
          const anchor = meals.indexOf(item)
          return (
            <Fragment key={item.id}>
              {anchor >= 0 && (
                <MealSlot
                  target={{ ...target, before: item.id, preview }}
                  before={item.title}
                  after={meals[anchor - 1]?.title}
                  open={open}
                />
              )}
              {preview ? (
                <div className="block-heading meal-anchor">
                  <div className="task-line">
                    {mealIcons[item.meal!]}
                    <button
                      className="task-label"
                      title="Click to edit text"
                      onClick={() => open({ id: item.id, preview })}
                    >
                      {item.title}
                    </button>
                    <IconButton name={`Edit ${item.title}`} onClick={() => open({ id: item.id, preview })}>
                      <Ellipsis />
                    </IconButton>
                  </div>
                </div>
              ) : (
                <Row
                  siblings={rows}
                  index={i}
                  place={target.place}
                  parent={target.parent}
                  open={open}
                  depth={depth}
                  historical={historical || !!item.moved}
                />
              )}
            </Fragment>
          )
        })}
        {day && <MealSlot target={{ ...target, preview }} after={meals.at(-1)?.title} open={open} />}
      </div>
      {!items.length && empty}
      {!day && !historical && <Composer autoOpen={autoOpen} target={target} />}
    </div>
  )
}

export function DropZone({
  place,
  children,
  className,
}: {
  place: string
  children: ReactNode
  className: string
}) {
  const drop = useDrop({ place })
  return (
    <section className={className + drop.highlight} {...drop.events}>
      {children}
    </section>
  )
}
