import { useEffect, useEffectEvent, useId, useLayoutEffect, useRef, useState } from 'react'
import { Coffee, Pause, Pin, Play, RotateCcw, SkipForward, Timer as TimerIcon, PinOff } from 'lucide-react'
import { advance, clockText, minutes, nextIfElapsed, playPause, ready, remaining } from './pomodoro.ts'
import { IconButton, usePlanner } from './ui.tsx'

type Props = { visible: boolean; docked: boolean; onDock: (on: boolean) => void; canDock: boolean }
const names = { focus: 'Focus', short: 'Short break', long: 'Long break' }

// The scale stays still; only the remaining arc and its endpoint move.
const scale = Array.from({ length: 60 }, (_, i) => (
  <line key={i} x1="100" x2="100" y1="17" y2={i % 5 ? 19 : 23} transform={`rotate(${6 * i} 100 100)`} />
))

function Dial({ fraction }: { fraction: number }) {
  return (
    <svg className="timer-dial" viewBox="0 0 200 200" fill="none" aria-hidden="true">
      <circle className="timer-track" cx="100" cy="100" r="92" strokeWidth="8" />
      <g className="timer-scale">{scale}</g>
      <circle
        cx="100"
        cy="100"
        r="92"
        pathLength="1"
        stroke="currentColor"
        strokeWidth="8"
        strokeLinecap="round"
        strokeDasharray={`${fraction} 1`}
        transform="rotate(-90 100 100)"
      />
      <circle
        className="timer-hand"
        cx="100"
        cy="8"
        r="5.5"
        strokeWidth="2"
        fill="currentColor"
        transform={`rotate(${fraction * 360} 100 100)`}
      />
    </svg>
  )
}

function LoggingTip() {
  const id = useId()
  const [open, setOpen] = useState<'hover' | 'focus' | 'tap' | null>(null)
  useEffect(() => {
    if (!open) return
    // Hover can reveal the tip while keyboard focus is elsewhere.
    function dismiss(e: KeyboardEvent) {
      if (e.key === 'Escape' && !e.isComposing) setOpen(null)
    }
    document.addEventListener('keydown', dismiss)
    return () => document.removeEventListener('keydown', dismiss)
  }, [open])
  return (
    <div className="timer-tip" onPointerLeave={() => open === 'hover' && setOpen(null)}>
      <button
        type="button"
        className="link"
        aria-describedby={id}
        onPointerEnter={(e) => {
          if (e.pointerType !== 'touch' && !open) setOpen('hover')
        }}
        onFocus={(e) => {
          if (e.currentTarget.matches(':focus-visible')) setOpen('focus')
        }}
        onBlur={() => setOpen(null)}
        onClick={(e) => {
          e.currentTarget.focus({ preventScroll: true })
          setOpen(open === 'tap' ? null : 'tap')
        }}
      >
        2 Pomo = 1 hr?
      </button>
      <span id={id} role="tooltip" hidden={!open}>
        2 × 25 minutes = 50 minutes of focus. You can log this manually as 1 hour of deep work. Not automatic.
      </span>
    </div>
  )
}

export function Pomodoro({ visible, docked, onDock, canDock }: Props) {
  const { notify } = usePlanner()
  const [timer, setTimer] = useState(() => ready())
  const [autoStart, setAutoStart] = useState(false)
  const [now, tick] = useState(Date.now)
  const [notice, setNotice] = useState('')
  const focus = timer.phase === 'focus'
  const running = timer.endAt !== undefined
  const left = remaining(timer, now)
  const duration = minutes[timer.phase] * 60000
  const paused = !running && timer.remaining !== duration
  const label = running ? 'Pause' : paused ? 'Resume' : 'Start'
  const announce = useEffectEvent((text: string) => {
    if (!docked) notify(text)
  })
  const desktop = window.plannerDesktop
  const pin = useRef<HTMLButtonElement>(null)
  const plan = useRef<{ top: number; width: number; height: number } | null>(null)
  function dock(on: boolean) {
    const top = pin.current?.closest('main')?.scrollTop ?? 0
    const width = innerWidth
    const height = innerHeight
    if (desktop?.dockTimer?.(on)) {
      if (on) plan.current = { top, width, height }
      onDock(on)
    } else notify('Could not change the timer window. Exit full screen and try again.')
  }
  useLayoutEffect(() => {
    const previous = plan.current
    if (!previous) return
    // Focus the relabelled button once, before the next Tab or click, not the native window.
    pin.current?.focus({ preventScroll: true })
    if (docked) return
    plan.current = null
    const main = pin.current?.closest('main')
    if (!main || !previous.top) return
    // Hiding the plan resets its scroll. Electron can restore size, zoom and maximization separately.
    const controller = new AbortController()
    const stop = () => controller.abort()
    const restore = () => {
      main.scrollTop = previous.top
      if (innerWidth === previous.width && innerHeight === previous.height) stop()
    }
    window.addEventListener('resize', restore, { signal: controller.signal })
    for (const event of ['pointerdown', 'wheel', 'keydown'])
      window.addEventListener(event, stop, { signal: controller.signal, capture: true })
    restore()
    return stop
  }, [docked])
  useEffect(() => {
    if (!docked) return
    function restore(e: KeyboardEvent) {
      if (e.key === 'Escape' && !e.repeat && !e.defaultPrevented && !e.isComposing) dock(false)
    }
    document.addEventListener('keydown', restore)
    return () => document.removeEventListener('keydown', restore)
  }, [docked])
  useEffect(() => {
    if (timer.endAt === undefined) return
    // Use a deadline: a sleeping laptop or a throttled tab must not extend a session.
    let ended = false
    function refresh() {
      const time = Date.now()
      if (ended) return
      tick(time)
      const next = nextIfElapsed(timer, time, autoStart)
      if (!next) return
      ended = true
      const text = autoStart
        ? `${names[timer.phase]} complete. ${names[next.phase]} started.`
        : focus
          ? 'Focus complete. Time for a break!'
          : 'Break complete. Ready to focus?'
      setTimer(next)
      setNotice(text)
      announce(text)
      desktop?.timerEnded?.(focus)
    }
    const id = setInterval(refresh, 250)
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('focus', refresh)
    return () => {
      window.removeEventListener('focus', refresh)
      document.removeEventListener('visibilitychange', refresh)
      clearInterval(id)
    }
  }, [timer, desktop, focus, autoStart])
  if (!visible) return null
  function control() {
    const time = Date.now()
    tick(time)
    setNotice('')
    // A deliberate Pause at the deadline must not start another interval.
    setTimer(nextIfElapsed(timer, time, false) ?? playPause(timer, time))
  }
  return (
    <aside
      className={`pomodoro no-print ${focus ? 'timer-focus' : 'timer-break'}`}
      aria-label="Pomodoro"
      data-phase={timer.phase}
    >
      <div className="timer-brand">
        {focus ? <TimerIcon /> : <Coffee />}
        <strong>Pomodoro</strong>
      </div>
      <div className="timer-face">
        <Dial fraction={Math.min(1, left / duration)} />
        <span>{names[timer.phase]}</span>
        <strong role="timer" aria-label={`${names[timer.phase]} time remaining`}>
          {clockText(left)}
        </strong>
        <small>{running ? 'Running' : paused ? 'Paused' : 'Ready'}</small>
      </div>
      <div className="timer-controls">
        <IconButton
          name="Reset interval"
          onClick={() => {
            setTimer(ready(timer.phase, timer.completed))
            setNotice('')
          }}
        >
          <RotateCcw />
        </IconButton>
        <IconButton name={`${label} ${focus ? 'focus' : 'break'}`} className="timer-toggle" onClick={control}>
          {running ? <Pause fill="currentColor" /> : <Play fill="currentColor" />}
          <span>{label}</span>
        </IconButton>
        <IconButton
          name="Skip interval"
          onClick={() => {
            setTimer(advance(timer, false))
            setNotice('')
          }}
        >
          <SkipForward fill="currentColor" />
        </IconButton>
      </div>
      <div className="timer-foot">
        <div className="timer-message" role="status">
          {notice}
        </div>
        <small title="Hours are entered manually. This timer never changes the daily total.">
          No hours logged automatically
        </small>
        {!docked && <LoggingTip />}
      </div>
      <div className="timer-options">
        <label className="timer-auto" title="Start the next focus or break automatically this session">
          <input type="checkbox" checked={autoStart} onChange={(e) => setAutoStart(e.target.checked)} />
          Auto-start
        </label>
        {desktop?.dockTimer && (
          <button
            type="button"
            ref={pin}
            className="pin-timer primary"
            disabled={!canDock && !docked}
            title={
              docked ? 'Return to planner · Esc' : 'Keep a narrow timer on top at the edge of the screen'
            }
            onKeyDown={(e) => {
              if (e.repeat && (e.key === 'Enter' || e.key === ' ')) e.preventDefault()
            }}
            onClick={() => dock(!docked)}
          >
            {docked ? (
              <>
                <PinOff />
                Back to plan
              </>
            ) : (
              <>
                <Pin />
                Pin timer
              </>
            )}
          </button>
        )}
      </div>
    </aside>
  )
}
