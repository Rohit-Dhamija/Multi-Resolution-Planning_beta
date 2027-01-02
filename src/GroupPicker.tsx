import { useId, useRef } from 'react'
import { Check, Palette, Plus } from 'lucide-react'
import { groupColors, groupPaint, isCustomColor, nextGroupColor, type GroupColor } from './groupColors.ts'
import { namedGroup, suggestedGroup, type GroupChoice, type Suggestion } from './groups.ts'
import { usePlanner } from './ui.tsx'
import type { PlanGroup } from './workspace.ts'

export function GroupColors({ value, change }: { value: GroupColor; change: (color: GroupColor) => void }) {
  const input = useRef<HTMLInputElement>(null)
  const { data } = usePlanner()
  const custom = isCustomColor(value)
  return (
    <fieldset className="group-colors">
      <legend>Group color</legend>
      {groupColors.map((color) => (
        <button type="button" key={color} aria-pressed={value === color} onClick={() => change(color)}>
          <span style={{ backgroundColor: groupPaint(color).accent }}>{value === color && <Check />}</span>
          {color[0].toUpperCase() + color.slice(1)}
        </button>
      ))}
      <button
        type="button"
        aria-pressed={custom}
        title="More colors"
        aria-label={custom ? `More colors, selected ${value}` : 'More colors'}
        onClick={() => input.current?.click()}
      >
        {custom ? (
          <>
            <span style={{ backgroundColor: value }} />
            {value.toUpperCase()}
          </>
        ) : (
          <>
            <Palette /> More colors
          </>
        )}
      </button>
      <input
        hidden
        ref={input}
        type="color"
        aria-label="Custom group color"
        value={groupPaint(value).accent}
        onChange={(e) => {
          const hex = e.target.value.toLowerCase()
          if (isCustomColor(hex)) change(groupColors.find((c) => groupPaint(c).accent === hex) ?? hex)
        }}
      />
      {custom && data.version === 4 && (
        <small role="status">
          Saving a custom color upgrades this workspace. Version 1.0.0 won’t open it or new backups. Keep a
          copy of your current backup.
        </small>
      )}
    </fieldset>
  )
}

export function GroupPicker({
  groups,
  goals = [],
  value,
  change,
  optional = false,
  label = 'Group',
  source = 'long-term vision',
  suggestionHint = `This activity from your ${source} becomes a group here.`,
}: {
  groups: PlanGroup[]
  goals?: Suggestion[]
  value: GroupChoice
  change: (choice: GroupChoice) => void
  optional?: boolean
  label?: string
  source?: 'long-term vision' | 'short-term projects'
  suggestionHint?: string
}) {
  const id = useId()
  const suggested = goals.filter((goal) => !namedGroup(groups, goal.name))
  const names = new Map<string, number>()
  for (const { name } of suggested) names.set(name.toLowerCase(), (names.get(name.toLowerCase()) ?? 0) + 1)
  const draft = typeof value === 'string' ? undefined : value
  const saved = groups.find((g) => g.id === value)
  const index = suggested.findIndex((g) => g.name === draft?.name && g.parent === draft.parent)
  const selected = draft ? (draft.custom ? 'new:' : `activity:${index}`) : (saved?.id ?? '')
  function create() {
    change({ name: '', color: nextGroupColor(groups), custom: true })
  }
  function select(key: string) {
    if (key === 'new:') create()
    else if (key.startsWith('activity:')) change(suggestedGroup(groups, suggested[Number(key.slice(9))]))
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
        <label htmlFor={id}>{label}</label>
        {!draft?.custom && (
          <button type="button" className="link" onClick={create}>
            <Plus /> New group
          </button>
        )}
      </div>
      <div className="group-selection">
        {(saved || draft) && <span style={{ backgroundColor: groupPaint((saved ?? draft)?.color).accent }} />}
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
            <optgroup label={`From ${source}`}>
              {suggested.map(({ name, parent }, i) => (
                <option key={i} value={`activity:${i}`}>
                  {names.get(name.toLowerCase()) === 1 ? name : `${name} — ${parent ?? 'Ungrouped'}`}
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
        <small>{suggestionHint}</small>
      ) : null}
      {draft && <GroupColors value={draft.color} change={(color) => change({ ...draft, color })} />}
    </div>
  )
}
