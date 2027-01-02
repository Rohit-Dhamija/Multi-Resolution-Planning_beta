import { useLayoutEffect, useRef, type MouseEvent } from 'react'
import { indentParent, insert, locate, originalPosition, splitTask } from './dayPlan.ts'
import { makeBlock, type Block } from './workspace.ts'
import { usePlanner } from './ui.tsx'

// A draft is anchored to a real row, never an empty task in the saved outline.
export type Entry = {
  id: string
  where: 'edit' | 'before' | 'after' | 'child'
  text?: string
  caret?: number
}

export function clickedCaret(e: MouseEvent<HTMLButtonElement>) {
  if (!e.detail) return
  const point = document.caretPositionFromPoint?.(e.clientX, e.clientY)
  if (point?.offsetNode === e.currentTarget.firstChild) return point.offset
}

export function TaskEntry({
  entry,
  item,
  siblings,
  index,
  parent,
  start,
  finish,
  toggle,
}: {
  entry: Entry
  item?: Block
  siblings: Block[]
  index: number
  parent?: string
  start: (entry: Entry) => void
  finish: (focus?: string) => void
  toggle?: (title: string) => void
}) {
  const { edit } = usePlanner()
  const field = useRef<HTMLTextAreaElement>(null)
  const handled = useRef(false)
  const draft = entry.where !== 'edit'
  useLayoutEffect(() => {
    const input = field.current!
    const caret = entry.caret ?? input.value.length
    input.focus()
    input.setSelectionRange(caret, caret)
  }, [entry])

  function save(value: string, caret?: number, checked = false) {
    handled.current = true
    const text = value.trim()
    const enter = caret !== undefined
    if (!text) return finish(enter ? entry.id : undefined)
    let id = entry.id
    let suffix: string | undefined
    const split =
      enter && !checked && (draft || !!toggle) && value.slice(0, caret).trim() && value.slice(caret).trim()
    if (draft || split || text !== item?.title) {
      edit((w) => {
        const position = locate(w, entry.id)!
        if (draft) {
          const fresh = makeBlock(text)
          fresh.done = checked
          const target =
            entry.where === 'child' ? { place: position.place, parent: entry.id } : originalPosition(position)
          if (entry.where === 'before') target.before = entry.id
          insert(w, fresh, target)
          id = fresh.id
        } else position.item.title = text
        if (split) suffix = splitTask(w, id, value, caret)
      })
    }
    if (!enter || checked || (!draft && !toggle)) return finish(enter ? id : undefined)
    if (suffix) start({ id: suffix, where: 'edit', caret: 0 })
    else start({ id, where: value.slice(0, caret).trim() ? 'after' : 'before' })
  }

  return (
    <textarea
      ref={field}
      rows={1}
      className="task-label rename-inline"
      aria-label={draft ? 'New task title' : 'Edit block title'}
      defaultValue={entry.text ?? item?.title ?? ''}
      onBlur={(e) => {
        if (!handled.current) save(e.currentTarget.value)
      }}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing || e.defaultPrevented || e.altKey) return
        const { value, selectionStart, selectionEnd, selectionDirection } = e.currentTarget
        const caret = selectionDirection === 'backward' ? selectionStart : selectionEnd
        if (e.key === 'Escape') {
          e.preventDefault()
          handled.current = true
          finish(entry.id)
        } else if (e.key === 'Tab' && draft && !e.ctrlKey && !e.metaKey) {
          const anchor = e.shiftKey ? parent : indentParent(siblings, index)
          if (!anchor) return
          e.preventDefault()
          if (e.repeat) return
          handled.current = true
          start({ id: anchor, where: e.shiftKey ? 'after' : 'child', text: value, caret })
        } else if (e.key === 'Enter') {
          e.preventDefault()
          if (e.repeat || e.shiftKey) return
          if (e.ctrlKey || e.metaKey) {
            if (draft) save(value, caret, true)
            else toggle?.(value.trim())
          } else save(value, caret)
        }
      }}
    />
  )
}
