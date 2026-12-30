import { Fragment, useEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react'
import {
  AlignLeft,
  ArrowDown,
  ArrowUp,
  CalendarPlus2,
  ChevronDown,
  ChevronRight,
  Ellipsis,
  GripVertical,
  Heading2,
  IndentDecrease,
  IndentIncrease,
  ListPlus,
  Moon,
  Plus,
  SquareCheck,
  Sun,
  Trash2,
  Triangle,
  X,
} from 'lucide-react'
import { longDate, validDay } from './calendar.ts'
import {
  actionable,
  beginDay,
  firstMeal,
  freshDay,
  insert,
  locate,
  move,
  originalPosition,
  remove,
  type Target,
} from './dayPlan.ts'
import {
  isMatrix,
  journalDay,
  kinds,
  makeBlock,
  matrixLabels,
  quadrants,
  validHours,
  type Block,
  type Kind,
  type Task,
  type Workspace,
} from './workspace.ts'
import { Confirm, ErrorLine, IconButton, LabeledDate, Modal, Submit, usePlanner, type Close } from './ui.tsx'
import { message } from './portable.ts'

const names = { task: 'To-do', toggle: 'Toggle', heading: 'Heading', note: 'Text' }
const symbols = { task: SquareCheck, toggle: ChevronRight, heading: Heading2, note: AlignLeft }
const mealIcons = { lunch: <Sun />, dinner: <Moon /> }
const dragType = 'application/x-planning-task'
type InsertTarget = Target & { preview?: Task[] }
export type EditorState =
  { id: string; preview?: Task[] } | { target: InsertTarget; title: string; kind: Kind }
type Open = (state: EditorState) => void

// A preview supplies real insertion positions, but becomes part of the day only on save or drop.
function commitMeals(w: Workspace, preview?: Task[]) {
  if (preview && freshDay(w, preview[0].place)) w.tasks.push(...structuredClone(preview))
}

export function HoursInput({
  name,
  value = '',
  change,
}: {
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
      title={
        valid
          ? 'Actual deep work hours on this item only. Child entries are added separately.'
          : 'Enter a decimal from 0 to 24'
      }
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
      <small>h</small>
      {!valid && <span role="alert">0–24 h</span>}
    </label>
  )
}

function TypeSelect({
  kind,
  change,
  compact = false,
}: {
  kind: Kind
  change: (kind: Kind) => void
  compact?: boolean
}) {
  const Icon = symbols[kind]
  return (
    <label className="type-select" title="Choose block type">
      <Icon />
      {!compact && names[kind]}
      <ChevronDown />
      <select aria-label="Choose block type" value={kind} onChange={(e) => change(e.target.value as Kind)}>
        {kinds.map((k) => (
          <option value={k} key={k}>
            {names[k]}
          </option>
        ))}
      </select>
    </label>
  )
}

export function BlockEditor({
  state,
  showCompletedMatrix,
  close,
}: { state: EditorState; showCompletedMatrix: boolean } & Close) {
  const { data, edit, date, notify } = usePlanner()
  const preview = 'id' in state ? state.preview : state.target.preview
  const current = 'id' in state ? locate(preview ? { ...data, tasks: preview } : data, state.id) : undefined
  const target = 'target' in state ? state.target : originalPosition(current!)
  const [item, setItem] = useState(() =>
    'title' in state ? makeBlock(state.title, state.kind) : structuredClone(current!.item),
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
    if (!checkable && item.hours) {
      setError('Clear the logged hours before changing this task into a non-task block.')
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
      next.folded = false
      if (next.kind === 'task') next.kind = 'toggle'
    }
    try {
      edit((w) => {
        if (current || to === target.place) commitMeals(w, preview)
        if (!current) insert(w, next, to === target.place ? target : { place: to })
        else {
          Object.assign(locate(w, item.id)!.item, next)
          if (position) move(w, item.id, position)
          else if (to !== target.place) move(w, item.id, { place: to })
        }
      })
      if (to !== target.place)
        notify(isMatrix(to) ? `Moved to ${matrixLabels[to]}` : `Moved to ${longDate(to)}`)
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
  const siblings = current ? (filterDone ? current.siblings.filter((s) => !s.done) : current.siblings) : []
  const index = current ? siblings.indexOf(current.item) : 0
  return (
    <Modal
      title={`${current ? 'Edit' : 'Add'} ${item.kind === 'task' ? 'task' : names[item.kind].toLowerCase()}`}
      close={close}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault()
          save()
        }}
      >
        <div className="block-editor-title">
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
            Turn into
            <select value={item.kind} onChange={(e) => setItem({ ...item, kind: e.target.value as Kind })}>
              {kinds.map((k) => (
                <option key={k} value={k}>
                  {names[k]}
                </option>
              ))}
            </select>
          </label>
        </div>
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
          label={
            current ? 'Save changes' : `Add ${item.kind === 'task' ? 'task' : names[item.kind].toLowerCase()}`
          }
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

function useMove() {
  const { edit, notify, data } = usePlanner()
  return (id: string, to: InsertTarget, description?: string) => {
    const p = locate(data, id)
    if (!p) return
    const original = originalPosition(p)
    try {
      edit((w) => {
        commitMeals(w, to.preview)
        move(w, id, to)
      })
      if (description)
        notify(description, () => {
          try {
            edit((w) => move(w, id, original))
          } catch (e) {
            notify(message(e))
          }
        })
    } catch (e) {
      notify(message(e))
    }
  }
}

function Composer({ target, open, focusKey = 0 }: { target: Target; open: Open; focusKey?: number }) {
  const { edit } = usePlanner()
  const [text, setText] = useState('')
  const [kind, setKind] = useState<Kind>('task')
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (focusKey) input.current?.focus()
  }, [focusKey])
  const matrix = isMatrix(target.place)
  const child = !!target.parent
  const small = matrix || child
  const hint =
    kind === 'task'
      ? child
        ? 'Add subtask'
        : matrix
          ? 'Add task'
          : 'Add a task · Enter'
      : `Add ${names[kind].toLowerCase()}…`
  function add() {
    const label = text.trim()
    if (label) {
      edit((w) => insert(w, makeBlock(label, kind), target))
      setText('')
      if (kind === 'heading' || kind === 'note') setKind('task')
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
          if (e.key === 'Escape') {
            setText('')
            setKind('task')
          }
          if (e.key === ' ') {
            const shortcut = (
              { '#': 'heading', '>': 'toggle', '[]': 'task', '-': 'note' } as Record<string, Kind>
            )[text]
            if (shortcut && kinds.includes(shortcut)) {
              e.preventDefault()
              setKind(shortcut)
              setText('')
            }
          }
        }}
      />
      <TypeSelect
        kind={kind}
        compact={small}
        change={(k) => {
          setKind(k)
          input.current?.focus()
        }}
      />
      {!small && (
        <IconButton
          name="Add task with details"
          onClick={() => {
            open({ target, title: text, kind })
            setText('')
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
}: {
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
  const expandable = !!(item.kind === 'toggle' || item.steps.length || item.note)
  const expanded = expandable && !item.folded
  function change(fn: (b: Block) => void) {
    edit((w) => fn(locate(w, item.id)!.item))
  }
  function addChild() {
    if (!expandable || !expanded)
      change((b) => {
        if (b.kind === 'task') b.kind = 'toggle'
        b.folded = false
      })
    requestChild((n) => n + 1)
  }
  function toggle() {
    if (!expandable) return addChild()
    change((b) => {
      b.folded = expanded
    })
  }
  function dropTarget(e: DragEvent) {
    const r = e.currentTarget.getBoundingClientRect()
    const ratio = (e.clientY - r.top) / r.height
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
      className={`task block-${item.kind} ${item.done ? 'done' : ''} ${meal ? 'meal-anchor' : ''}`}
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
        {actionable(item) || expandable ? (
          <button
            type="button"
            title={expandable ? (expanded ? 'Collapse' : 'Expand') : 'Turn into toggle'}
            aria-label={
              expandable
                ? `${expanded ? 'Collapse' : 'Expand'} ${item.title}`
                : `Turn ${item.title} into a toggle`
            }
            aria-expanded={expanded}
            onClick={toggle}
            className={`icon twist ${expandable ? '' : 'empty'}`}
          >
            {expandable ? <Triangle /> : <ChevronRight />}
          </button>
        ) : null}
        {actionable(item) && (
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
        {typing ? (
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
        {actionable(item) && !matrix && (
          <HoursInput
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
        <div className="item-tools">
          {matrix && !item.done && (
            <IconButton
              className="schedule-task"
              name={`Move to day plan · ${longDate(date)}`}
              onClick={() => moved(item.id, { place: date }, `Moved to ${longDate(date)}`)}
            >
              <CalendarPlus2 />
            </IconButton>
          )}
          {item.kind === 'heading' && !meal && (
            <IconButton
              name={`Add task after ${item.title}`}
              onClick={() => open({ target: { place, parent, before }, title: '', kind: 'task' })}
            >
              <Plus />
            </IconButton>
          )}
          {actionable(item) && (
            <IconButton name={`Add subtask to ${item.title}`} onClick={addChild}>
              <Plus />
            </IconButton>
          )}
          <IconButton name={`Edit ${item.title}`} onClick={() => open({ id: item.id })}>
            <Ellipsis />
          </IconButton>
        </div>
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
      onClick={() => open({ target, title: '', kind: 'task' })}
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
  focusKey = 0,
  empty,
}: {
  items: Block[]
  target: Target
  open: Open
  depth?: number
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
                />
              )}
            </Fragment>
          )
        })}
        {lastMeal && <MealSlot target={{ ...target, preview }} after={lastMeal.title} open={open} />}
      </div>
      {!items.length && empty}
      {!above && composer}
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
