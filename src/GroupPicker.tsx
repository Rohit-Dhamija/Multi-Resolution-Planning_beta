import { useId } from 'react'
import { Check, Plus } from 'lucide-react'
import { groupColors, groupPaint, nextGroupColor, type GroupColor } from './groupColors.ts'
import { namedGroup, type GroupChoice } from './groups.ts'
import type { PlanGroup } from './workspace.ts'

export function GroupColors({ value, change }: { value: GroupColor; change: (color: GroupColor) => void }) {
  return (
    <fieldset className="group-colors">
      <legend>Group color</legend>
      {groupColors.map((color) => (
        <button type="button" key={color} aria-pressed={value === color} onClick={() => change(color)}>
          <span style={{ backgroundColor: groupPaint(color).accent }}>{value === color && <Check />}</span>
          {color[0].toUpperCase() + color.slice(1)}
        </button>
      ))}
    </fieldset>
  )
}

export function GroupPicker({
  groups,
  goals = [],
  value,
  change,
  optional = false,
}: {
  groups: PlanGroup[]
  goals?: string[]
  value: GroupChoice
  change: (choice: GroupChoice) => void
  optional?: boolean
}) {
  const id = useId()
  const suggested = goals.filter((goal) => !namedGroup(groups, goal))
  const draft = typeof value === 'string' ? undefined : value
  const saved = groups.find((g) => g.id === value)
  const selected = draft ? (draft.custom ? 'new:' : `vision:${draft.name}`) : (saved?.id ?? '')
  function create() {
    change({ name: '', color: nextGroupColor(groups), custom: true })
  }
  function select(key: string) {
    if (key === 'new:') create()
    else if (key.startsWith('vision:')) change({ name: key.slice(7), color: nextGroupColor(groups) })
    else change(key)
  }
  if (optional && !groups.length && !draft)
    return (
      <button type="button" className="link group-create" onClick={create}>
        <Plus /> New group
      </button>
    )
  return (
    <div className="group-picker">
      <div className="spread">
        <label htmlFor={id}>Group</label>
        {!draft?.custom && (
          <button type="button" className="link" onClick={create}>
            <Plus /> New group
          </button>
        )}
      </div>
      <div className="group-selection">
        {saved && <span style={{ backgroundColor: groupPaint(saved.color).accent }} />}
        <select
          id={id}
          value={selected}
          title={saved?.name ?? draft?.name}
          onChange={(e) => select(e.target.value)}
        >
          <option value="">Ungrouped</option>
          {groups.map((g) => (
            <option key={g.id} value={g.id}>
              {g.name}
            </option>
          ))}
          {!!suggested.length && (
            <optgroup label="From long-term vision">
              {suggested.map((name) => (
                <option key={name} value={`vision:${name}`}>
                  {name}
                </option>
              ))}
            </optgroup>
          )}
          <option value="new:">New group…</option>
        </select>
      </div>
      {draft?.custom ? (
        <label>
          Group name
          <input
            required
            autoFocus
            value={draft.name}
            onChange={(e) => change({ ...draft, name: e.target.value })}
          />
        </label>
      ) : draft ? (
        <small>This will create a group named after your long-term goal.</small>
      ) : !saved && suggested.length ? (
        <small>Choose a long-term goal from the list or create your own group.</small>
      ) : null}
      {draft && <GroupColors value={draft.color} change={(color) => change({ ...draft, color })} />}
    </div>
  )
}
