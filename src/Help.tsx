import { useEffect, useRef, useState } from 'react'
import {
  ArrowRight,
  Bell,
  BookOpen,
  CalendarPlus,
  ChartGantt,
  ChevronRight,
  Compass,
  Eye,
  EyeOff,
  HardDrive,
  ListChecks,
  Moon,
  Timer,
} from 'lucide-react'
import { titles } from './horizons.ts'
import { isMatrix, type Page } from './workspace.ts'
import { Modal, usePlanner, type Close } from './ui.tsx'
import { carryLabel } from './Daily.tsx'
import { WindowsSetup, type WindowsStartup } from './WindowsSetup.tsx'
import { iso } from './calendar.ts'
import './help.css'

const nextTab = { vision: 'projects', projects: 'monthly', monthly: 'daily' } as const
const tourSteps = ['vision', 'projects', 'monthly', 'daily', 'matrix', 'carry'] as const

// The real tabs remain usable. A user can follow the highlighted tab, use
// the equivalent button here, or leave the tour without making any changes.
export function PlannerTour({ page, openMatrix, close }: Close & { page: Page; openMatrix: () => void }) {
  const { navigate, data, date, clock } = usePlanner()
  const [dayStep, show] = useState<'daily' | 'matrix' | 'carry'>('daily')
  const step = page === 'daily' ? dayStep : page
  const matrixBefore = useRef(new Set<string>())
  const launchMatrix = () => {
    matrixBefore.current = new Set(data.tasks.filter((t) => isMatrix(t.place)).map((t) => t.id))
    openMatrix()
    show('matrix')
  }
  useEffect(() => {
    if (step === 'matrix' && data.tasks.some((t) => isMatrix(t.place) && !matrixBefore.current.has(t.id)))
      show('carry')
  }, [step, data.tasks])
  useEffect(() => {
    const cancel = (event: KeyboardEvent) => {
      if (
        event.key === 'Escape' &&
        !event.defaultPrevented &&
        !document.querySelector('dialog[open], .chart-expanded')
      )
        close()
    }
    window.addEventListener('keydown', cancel)
    return () => window.removeEventListener('keydown', cancel)
  }, [close])
  useEffect(() => {
    if (step === 'matrix') {
      const input = document.querySelector<HTMLInputElement>('.quadrant > .block-list > .quick input')
      input?.focus({ preventScroll: true })
      const target = input ?? document.querySelector('.daily-grid .matrix')
      target?.scrollIntoView({ block: 'center' })
    } else if (step === 'carry') {
      document.querySelector('main')?.scrollTo({ top: 0 })
    } else {
      // Keep the preview label in sight when examples are shown. Otherwise
      // reveal the first live entry without changing the user's saved zoom.
      const frame = requestAnimationFrame(() => {
        const first =
          step === 'daily'
            ? document.querySelector('.plan-body .task, .plan-body .meal-slot')
            : document.querySelector('.plan-examples h2, .chart-card .mark, .chart-card .no-row')
        if (!first) return
        const below = first.getBoundingClientRect().bottom > window.innerHeight
        first.scrollIntoView({ block: below ? 'center' : 'nearest', inline: 'nearest' })
      })
      return () => cancelAnimationFrame(frame)
    }
  }, [step])
  const next = page === 'daily' ? undefined : nextTab[page]
  const label = carryLabel(date, iso(clock))
  const tips = {
    vision: [
      'Long-term vision',
      'Start with a three-year view of your goals. Click Short-term projects above to see what brings one closer.',
    ],
    projects: [
      'Short-term projects',
      'This is where a goal becomes a project you can work on over several months. Click Monthly plan above.',
    ],
    monthly: [
      'Monthly plan',
      'Each column is a day. See when you’ll work on a task, then click Day plan above.',
    ],
    daily: [
      'Day plan',
      'Use + to add a task before Lunch, between meals or after Dinner. Check off tasks as you go.',
    ],
    matrix: [
      'Try the Eisenhower matrix',
      'Add something you want to remember in any box. Type a task and press Enter. You can drag it into a day later.',
    ],
    carry: [
      label,
      'The red button copies unfinished tasks to the next day. Completed tasks, the Daily Note and logged hours stay here.',
    ],
  }
  const [title, text] = tips[step]
  const last = step === 'carry'
  return (
    <aside className="planner-tour no-print" data-tour={step} aria-label="Guided tour">
      <div className="tour-position" aria-live="polite" aria-atomic="true">
        <span className="eyebrow">
          Tour · {tourSteps.indexOf(step) + 1} of {tourSteps.length}
        </span>
        <h2>{title}</h2>
      </div>
      <p>{text}</p>
      <div className="actions">
        {!last && (
          <button className="link" onClick={close}>
            Skip tour
          </button>
        )}
        <button
          className="primary"
          onClick={() => {
            if (next) navigate(next)
            else if (step === 'daily') launchMatrix()
            else if (step === 'matrix') show('carry')
            else close()
          }}
        >
          {next
            ? `Open ${titles[next]}`
            : step === 'daily'
              ? 'Try the matrix'
              : last
                ? 'Finish tour'
                : 'Next'}
          {!last && <ArrowRight />}
        </button>
      </div>
    </aside>
  )
}

type Destination = 'guide' | 'reviews' | 'files' | 'focus' | 'journal'

export function Help({
  close,
  open,
  replay,
  startup,
  examplesVisible,
  toggleExamples,
}: Close & {
  open: (panel: Destination) => void
  replay: () => void
  startup: WindowsStartup
  examplesVisible: boolean
  toggleExamples: () => void
}) {
  const exampleAction = examplesVisible ? 'Hide Example Goals' : 'See Example Goals'
  return (
    <Modal title="Help" close={close} wide>
      <div className="help-start">
        <button data-first onClick={replay}>
          <Compass />
          <span>
            <strong>Take the tour</strong>
            <small>Walk through your four tabs</small>
          </span>
        </button>
        <button onClick={() => open('guide')}>
          <ListChecks />
          <span>
            <strong>Guided setup</strong>
            <small>Start another goal in four steps</small>
          </span>
        </button>
        <button onClick={toggleExamples}>
          {examplesVisible ? <EyeOff /> : <Eye />}
          <span>
            <strong>{exampleAction}</strong>
            <small>Preview on all three Gantt charts</small>
          </span>
        </button>
      </div>
      <div className="help-topics">
        <details>
          <summary>
            <CalendarPlus />
            Planning the next day
            <ChevronRight />
          </summary>
          <p>
            Use + in the Day plan to add a task, or expand the Eisenhower matrix to drag one in. The red
            button beside the date copies the day’s structure and unfinished tasks. Tomorrow’s existing work
            stays in place. Copying again won’t duplicate the tasks you already copied.
          </p>
          <p>
            Click a task title to select it. Click again or press Enter to rename it, or press Escape to
            deselect it. Tab nests a selected task under the task just above it in the same section. You can
            also open the triangle beside a task and use + to add a subtask.
          </p>
          <p>
            Ctrl+D (⌘D on Mac) duplicates the selected task, its notes and editable subtasks. The copy starts
            unchecked with no logged hours. Delete removes the selected task. You’ll be asked to confirm if
            this would remove subtasks or logged work.
          </p>
          <p>
            Drag unfinished work back to the matrix or use the task menu to reschedule it. Time you’ve already
            logged stays on the original date.
          </p>
          <p>
            Undo reverses up to 20 recent edits in the current view. The Day plan and matrix share one undo
            history. Use Ctrl+Z (⌘Z on Mac) outside text fields, or the Undo button. Inside a text field or
            the LaTeX editor, the shortcut undoes typing instead. Undo can’t reverse a backup restore.
          </p>
        </details>
        <details>
          <summary>
            <BookOpen />
            Daily Note, journal and deep work history
            <ChevronRight />
          </summary>
          <p>
            Use <strong>Daily Note</strong> for a word or two about the day. Pick a color if you like. Expand{' '}
            <strong>Last 30 days</strong> to skim those notes and jump back to a date.
          </p>
          <p>
            <strong>Daily journal</strong> lets you search past days, read longer notes and revisit saved day
            plans. You don’t have to write anything twice.
          </p>
          <p>
            <strong>Deep work history</strong> next to Last 30 days plots the hours you entered. An empty time
            field isn’t a zero.
          </p>
          <div className="actions">
            <button onClick={() => open('journal')}>Daily journal</button>
            <button onClick={() => open('focus')}>Deep work history</button>
          </div>
        </details>
        <details>
          <summary>
            <Timer />
            Deep work hours and Pomodoro
            <ChevronRight />
          </summary>
          <p>
            Enter hours on a task without subtasks. Choose Parallel from the h menu for overlapping work that
            shouldn’t add hours. A parent shows the sum of its subtasks, even when collapsed. If you add
            subtasks after logging time, your earlier entry becomes a checked subtask with the same name.
            Click the day total to see the breakdown.
          </p>
          <p>
            The timer never logs hours. Turn on Auto-start to begin the next break or focus interval when the
            current one ends. On desktop, Pin timer keeps it on screen. Escape restores the planner.
          </p>
        </details>
        <details>
          <summary>
            <ChartGantt />
            Charts, milestones and snapshots
            <ChevronRight />
          </summary>
          <p>
            Drag a bar to move it or its edges to resize it. Click it for exact dates or progress. In Edit
            interval, Duplicate copies just the saved interval to a new row in the same group. It won’t apply
            unsaved changes. Hold Ctrl and scroll to zoom, or Shift and scroll to move left or right.
          </p>
          <p>
            New vision opens Guided setup. New project creates a group in Short-term projects. On Monthly
            plan, use New group to organize tasks. Use + on a group to add work to it, or Add activity to
            start without a group.
          </p>
          <p>
            TODAY follows your computer’s date when it’s in range. Adjust the line in Plan settings. For
            deadlines and other events, choose Milestone and give it a label and color. Drag the line or its
            label to move it, or click for an exact date. Turn off Show milestones to hide them without
            removing them or hiding TODAY.
          </p>
          <p>
            For a simple break between ungrouped rows, choose Add divider in the toolbar. Pick a color and use
            the row arrows to move the line.
          </p>
          <p>
            Save snapshot keeps the full chart even if you’ve hidden years. Scroll down to compare versions.
            Full screen opens the reader. Choose Show tools to edit.
          </p>
          <p>
            LaTeX edits the actual chart source. Apply with Ctrl+Enter or ⌘+Enter. The preview reads supported
            pgfgantt commands without running TeX.
          </p>
        </details>
        <details>
          <summary>
            <Bell />
            Plan reminders
            <ChevronRight />
          </summary>
          <p>
            Plan the next quarter in Long-term vision, the next month in Short-term projects and the rest of
            the month in Monthly plan. The daily reminder is for planning tomorrow. Reminders start at 3 p.m.
            local time. Change or remove them whenever you like.
          </p>
          <p>
            Open plan takes you to the scheduled plan. Mark planned saves a snapshot even if nothing changed.
            Charts keep snapshots in History. A daily reminder saves the scheduled day in Daily journal; use
            the red button separately to copy unfinished tasks.
          </p>
          <button onClick={() => open('journal')}>View day snapshots</button>
          <button onClick={() => open('reviews')}>Plan reminders</button>
        </details>
        <details>
          <summary>
            <HardDrive />
            Backup and restore
            <ChevronRight />
          </summary>
          <p>
            Your plans are saved locally. There is no built-in sync or encryption. Export a backup before
            moving computers. Restore replaces the destination workspace rather than merging it.
          </p>
          <p>Export day makes a read-only copy for a phone. It omits deep work hours and your Daily Note.</p>
          <button onClick={() => open('files')}>Backups</button>
        </details>
        {startup && <WindowsSetup startup={startup} />}
        <details>
          <summary>
            <Moon />
            Appearance
            <ChevronRight />
          </summary>
          <p>
            Use the top bar to switch the app theme. The moon or sun beside the chart views changes all Gantt
            charts and their snapshots separately. Charts always print on white paper.
          </p>
        </details>
      </div>
      <footer>
        <button onClick={close}>Done</button>
      </footer>
    </Modal>
  )
}
