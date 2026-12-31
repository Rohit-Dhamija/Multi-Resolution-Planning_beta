import { Fragment, useEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react'
import {
  ArrowDown,
  ArrowUp,
  CalendarPlus2,
  ChevronDown,
  Ellipsis,
  GripVertical,
  IndentDecrease,
  IndentIncrease,
  ListPlus,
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
  firstMeal,
  freshDay,
  hasPendingWork,
  insert,
  locate,
  move,
  originalPosition,
  remove,
  subtotal,
  type Target,
} from './dayPlan.ts'
import {
  actionable,
  isMatrix,
  journalDay,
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
      <Confirm
        title="Delete this block?"
        detail={`“${item.title}” will be removed with its nested content and any logged hours.`}
        action="Delete"
        close={() => setConfirm(false)}
        confirm={() => {
          edit((w) => {
            commitMeals(w, preview)
            remove(w, item.id)
            // A date deliberately cleared by the user is not a new day.
            if (!isMatrix(target.place) && !w.tasks.some((t) => t.place === target.place))
              journalDay(w, target.place)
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

// Restore the pre-move outline only while it is unchanged. This also restores
// meal anchors correctly without guessing whether they existed before the move.
function useMoveEdit() {
  const { edit, notify } = usePlanner()
  return (apply: (w: Workspace) => ReturnType<typeof move>, place: string) => {
    let before: Task[] = []
    let after = ''
    let description = ''
    edit((w) => {
      before = structuredClone(w.tasks)
      const result = apply(w)
      if (!result) return
      after = JSON.stringify(w.tasks)
      const target = isMatrix(place) ? matrixLabels[place] : longDate(place)
      description =
        result === 'continued'
          ? `Moved unfinished work to ${target}. Past work stayed on the original day.`
          : `Moved to ${target}`
    })
    if (description)
      notify(description, () => {
        try {
          edit((w) => {
            if (JSON.stringify(w.tasks) !== after)
              throw Error('The outline changed. Your latest edits were kept.')
            w.tasks = before
          })
        } catch (e) {
          notify(message(e))
        }
      })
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

function Composer({ target, open, focusKey = 0 }: { target: Target; open: Open; focusKey?: number }) {
  const { edit } = usePlanner()
  const [text, setText] = useState('')
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (focusKey) input.current?.focus()
  }, [focusKey])
  const matrix = isMatrix(target.place)
  const child = !!target.parent
  const small = matrix || child
  const hint = child ? 'Add subtask' : matrix ? 'Add task' : 'Add a task · Enter'
  function add() {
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
      onSubmit={(e) => {
        e.preventDefault()
        add()
      }}
    >
      <button type="submit" className="icon" aria-label="Save new task" title="Add">
        <Plus />
      </button>
      <input
        ref={input}
        placeholder={hint}
        value={text}
        aria-label={
          child
            ? 'Add subtask'
            : isMatrix(target.place)
              ? `Add to ${matrixLabels[target.place]}`
              : 'Add a task'
        }
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') setText('')
        }}
      />
      {!small && (
        <IconButton
          name="Add task with details"
          onClick={() => {
            open({ target, title: text, onAdded: () => setText('') })
          }}
        >
          <ListPlus />
        </IconButton>
      )}
    </form>
  )
}
function Row({
  item,
  place,
  parent,
  before,
  open,
  depth,
  historical,
}: {
  historical: boolean
  item: Block
  place: string
  parent?: string
  before?: string
  open: Open
  depth: number
}) {
  const { edit, date } = usePlanner()
  const [typing, setTyping] = useState(false)
  const [title, setTitle] = useState(item.title)
  const [spot, dropSpot] = useState<'' | 'before' | 'inside' | 'after'>('')
  const [focusChild, requestChild] = useState(0)
  const moved = useMove()
  const matrix = isMatrix(place)
  const meal = !parent && !matrix && item.kind === 'heading' && item.meal
  const [adding, setAdding] = useState(false)
  const filled = !!(item.steps.length || item.note)
  const expanded = filled ? !item.folded : adding
  function change(fn: (b: Block) => void) {
    edit((w) => fn(locate(w, item.id)!.item))
  }
  function toggle() {
    if (!filled) {
      setAdding(!adding)
      if (!adding) requestChild((n) => n + 1)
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
        className={`task-line ${spot ? 'drop-' + spot : ''}`}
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
              if (e.key === 'Enter') e.currentTarget.blur()
              if (e.key === 'Escape') {
                setTitle(item.title)
                setTyping(false)
              }
            }}
          />
        ) : (
          <button
            className="task-label"
            title="Click to edit text"
            onClick={() => {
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
      {expanded && (
        <div className={`task-details ${depth > 3 ? 'deep' : ''}`}>
          {item.note && <p className="task-note">{item.note}</p>}
          <BlockList
            items={item.steps}
            target={{ place, parent: item.id }}
            open={open}
            depth={depth + 1}
            focusKey={focusChild}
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
  const position = after ? `after ${after}` : `before ${before}`
  return (
    <button
      type="button"
      className={`meal-slot no-print${drop.highlight}`}
      aria-label={`Add task ${position}`}
      title={`Add or drop a task ${after && before ? `between ${after} and ${before}` : position}`}
      onClick={() => open({ target, title: '' })}
      {...drop.events}
    >
      <Plus />
      <span>{after ? `After ${after}` : `Before ${before}`}</span>
    </button>
  )
}

export function BlockList({
  items,
  target,
  open,
  depth = 0,
  historical = false,
  focusKey = 0,
  empty,
}: {
  items: Block[]
  target: Target
  open: Open
  depth?: number
  historical?: boolean
  focusKey?: number
  empty?: ReactNode
}) {
  const { data } = usePlanner()
  const drop = useDrop(target)
  const above = !target.parent && !isMatrix(target.place)
  const preview = useMemo(() => {
    if (!above || items.length || !freshDay(data, target.place)) return
    const draft: Workspace = { ...data, tasks: [] }
    beginDay(draft, target.place)
    return draft.tasks
  }, [above, data, items.length, target.place])
  const rows = preview ?? items
  const meals = above ? rows.filter((row) => row.kind === 'heading' && row.meal) : []
  const lastMeal = meals.at(-1)
  const composer = (
    <Composer
      focusKey={focusKey}
      target={above ? { ...target, before: firstMeal(items) } : target}
      open={open}
    />
  )
  return (
    <div className={`block-list${drop.highlight}`} {...drop.events}>
      {above && composer}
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
                  item={item}
                  place={target.place}
                  parent={target.parent}
                  before={items[i + 1]?.id}
                  open={open}
                  depth={depth}
                  historical={historical || !!item.moved}
                />
              )}
            </Fragment>
          )
        })}
        {lastMeal && <MealSlot target={{ ...target, preview }} after={lastMeal.title} open={open} />}
      </div>
      {!items.length && empty}
      {!above && !historical && composer}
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
