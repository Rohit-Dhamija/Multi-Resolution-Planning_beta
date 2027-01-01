import { Palette } from 'lucide-react'
import { beginDay } from './dayPlan.ts'
import { journalDay, noteColors } from './workspace.ts'
import { usePlanner } from './ui.tsx'
import './noteColor.css'

export function NoteColor({ date, current }: { date: string; current: string }) {
  const { data, edit } = usePlanner()
  return (
    <label className={`note-color note-ink ${current}`} title="Daily Note color">
      <Palette />
      <select
        aria-label="Daily Note color"
        value={current}
        onChange={(e) => {
          const color = noteColors.find((c) => c === e.target.value)
          edit((w) => {
            beginDay(w, date)
            const day = journalDay(w, date)
            if (color) day.noteColor = color
            else delete day.noteColor
          })
        }}
      >
        {data.days[date]?.note && <option value="">Default</option>}
        {noteColors.map((color) => (
          <option key={color} value={color}>
            {color[0].toUpperCase() + color.slice(1)}
          </option>
        ))}
      </select>
    </label>
  )
}
