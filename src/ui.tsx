import { createContext, useContext, useEffect, useId, useRef, type ReactNode } from 'react'
import { AlertTriangle, Redo2, Undo2, X } from 'lucide-react'
import type { Page, Workspace } from './workspace.ts'
import type { DayEdit } from './dayUndo.ts'

export type AppContext = {
  data: Workspace
  edit: (action: (next: Workspace) => void) => DayEdit | undefined
  undoDay?: () => void
  redoDay?: () => void
  notify: (text: string, undo?: DayEdit) => void
  download: (name: string, text: string) => boolean
  clock: Date
  now: string
  date: string
  navigate: (page: Page, dateOrPlan?: string) => void
  guide: () => void
}
export const PlannerContext = createContext<AppContext | null>(null)
export const usePlanner = () => useContext(PlannerContext)!
export type Close = { close: () => void }
export function Modal({
  title,
  close,
  children,
  wide = false,
  eyebrow,
}: Close & { title: string; children: ReactNode; wide?: boolean; eyebrow?: string }) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  useEffect(() => {
    const dlg = ref.current!
    dlg.showModal()
    dlg.querySelector<HTMLElement>('[data-first]')?.focus()
    return () => dlg.close()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-labelledby={id}
      className={wide ? 'wide' : ''}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div className="modal-inner">
        <header>
          <div>
            {eyebrow && <div className="eyebrow">{eyebrow}</div>}
            <h2 id={id}>{title}</h2>
          </div>
          <IconButton name="Close" onClick={close}>
            <X />
          </IconButton>
        </header>
        {children}
      </div>
    </dialog>
  )
}
export function IconButton({
  name,
  children,
  onClick,
  disabled,
  className = '',
}: {
  name: string
  children: ReactNode
  onClick: () => void
  disabled?: boolean
  className?: string
}) {
  return (
    <button
      type="button"
      title={name}
      aria-label={name}
      className={`icon ${className}`}
      onClick={onClick}
      disabled={disabled}
    >
      {children}
    </button>
  )
}
export function HistoryButtons({
  scope,
  undo,
  redo,
}: {
  scope: 'day' | 'chart'
  undo?: () => void
  redo?: () => void
}) {
  return (
    <div className="actions no-print">
      <IconButton name={`Undo ${scope} edit`} disabled={!undo} onClick={() => undo?.()}>
        <Undo2 />
      </IconButton>
      <IconButton name={`Redo ${scope} edit`} disabled={!redo} onClick={() => redo?.()}>
        <Redo2 />
      </IconButton>
    </div>
  )
}
export function ErrorLine({ error }: { error?: string }) {
  return error ? (
    <p role="alert" className="error-line">
      <AlertTriangle size={17} />
      {error}
    </p>
  ) : null
}
export function Confirm({
  title,
  detail,
  action,
  confirm,
  close,
}: Close & { title: string; detail: string; action: string; confirm: () => void }) {
  return (
    <Modal title={title} close={close}>
      <p>{detail}</p>
      <footer>
        <button type="button" data-first onClick={close}>
          Cancel
        </button>
        <button type="button" className="danger" onClick={confirm}>
          {action}
        </button>
      </footer>
    </Modal>
  )
}
export function Submit({
  close,
  label,
  disabled = false,
  extra,
}: Close & { label: string; disabled?: boolean; extra?: ReactNode }) {
  return (
    <footer>
      {extra}
      <span className="grow" />
      <button type="button" onClick={close}>
        Cancel
      </button>
      <button type="submit" disabled={disabled} className="primary">
        {label}
      </button>
    </footer>
  )
}
export function LabeledDate({
  date,
  onChange,
  name = 'Date',
  auto = false,
}: {
  date: string
  onChange: (d: string) => void
  name?: string
  auto?: boolean
}) {
  return (
    <label>
      {name}
      <input
        data-first={auto || undefined}
        type="date"
        required
        value={date}
        min="0001-01-01"
        max="9999-12-31"
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  )
}
