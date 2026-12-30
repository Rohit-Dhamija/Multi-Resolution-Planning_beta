import { Component, useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { Check, Download, X } from 'lucide-react'
import { iso, monthOf, planningDate, validDay } from './calendar.ts'
import { ensureMonth, workingMonth } from './guidedEntry.ts'
import type { Layer } from './horizons.ts'
import { blank, type Workspace, type Page, type Plan } from './workspace.ts'
import { exportText, loadWorkspace, message, persist } from './portable.ts'
import { ErrorLine, IconButton, PlannerContext } from './ui.tsx'
import { Daily } from './Daily.tsx'
import { Plans } from './Plans.tsx'
import { ExportDay, Files, Journal, Restore, ReviewAlerts, Reviews } from './Tools.tsx'
import { Pomodoro } from './Pomodoro.tsx'
import { Appearance, Guide } from './Guide.tsx'
import { Help, PlannerTour } from './Help.tsx'
import { useWindowsStartup, WindowsSetup } from './WindowsSetup.tsx'
import { FocusHistory } from './FocusHistory.tsx'
import { DayHeading, TopBar, type Panel, type Status } from './Chrome.tsx'
import { Logo } from './Scenery.tsx'
import './base.css'
import './chrome.css'
import './day.css'
import './plans.css'
import './organizer.css'
import './pomodoro.css'
import './theme.css'

const initial = loadWorkspace()

function App({ workspace }: { workspace: Workspace }) {
  const [clock, setClock] = useState(() => new Date())
  const now = planningDate(iso(clock))
  const [date, setDate] = useState(now)
  const [docked, setDocked] = useState(false)
  const [page, setPage] = useState<Page>('vision')
  const [tour, setTour] = useState(false)
  const [offerTheme, setOfferTheme] = useState(workspace.welcome)
  const startup = useWindowsStartup(workspace.welcome)
  const [selected, setSelected] = useState<Partial<Record<Layer, string>>>({})
  // Setup can add to the currently open chart outside its local undo history.
  const [guideRevision, refreshPlans] = useState(0)
  const [data, setData] = useState(workspace)
  const latest = useRef(data)
  const dirty = useRef(!initial.current && !initial.error)
  const [status, setStatus] = useState<Status>(initial.current ? 'Saved locally' : 'Local workspace')
  const [error, setError] = useState('')
  const [panel, open] = useState<Panel | null>(workspace.welcome ? 'guide' : null)
  const close = () => open(null)
  function finishGuide() {
    if (latest.current.welcome)
      edit((w) => {
        w.welcome = false
      })
    close()
  }
  useEffect(() => {
    document.documentElement.dataset.theme = data.theme
    if (data.theme === 'dark') setOfferTheme(false)
  }, [data.theme])
  useEffect(() => {
    if (docked && error) {
      window.plannerDesktop?.dockTimer?.(false)
      setDocked(false)
    }
  }, [docked, error])
  const [toast, toastState] = useState<{ text: string; undo?: () => void }>()
  const scroller = useRef<HTMLElement>(null)
  function notify(text: string, undo?: () => void) {
    toastState({ text, undo })
  }
  useEffect(() => {
    if (toast) {
      const id = setTimeout(() => toastState(undefined), 5000)
      return () => clearTimeout(id)
    }
  }, [toast])
  function edit(update: (next: Workspace) => void) {
    const next = structuredClone(latest.current)
    update(next)
    dirty.current = true
    latest.current = next
    setStatus('Saving…')
    setData(next)
  }
  const save = useCallback(() => {
    if (!dirty.current) return true
    const err = persist(latest.current)
    setError(err ?? '')
    setStatus(err ? 'Not saved' : 'Saved locally')
    dirty.current = !!err
    return !err
  }, [])
  useEffect(() => {
    if (dirty.current) {
      const timer = setTimeout(save, 220)
      return () => clearTimeout(timer)
    }
  }, [data, save])
  useEffect(() => {
    const unload = (e: BeforeUnloadEvent) => {
      if (!save()) {
        e.preventDefault()
        e.returnValue = true
      }
    }
    const check = () => {
      setClock(new Date())
      if (document.hidden) save()
    }
    const id = setInterval(check, 15000)
    window.addEventListener('beforeunload', unload)
    window.addEventListener('focus', check)
    document.addEventListener('visibilitychange', check)
    return () => {
      clearInterval(id)
      window.removeEventListener('beforeunload', unload)
      window.removeEventListener('focus', check)
      document.removeEventListener('visibilitychange', check)
    }
  }, [save])
  function replace(next: Workspace) {
    if (!save()) return 'The current workspace did not save. Export it before restoring another.'
    const err = persist(next, 'restore')
    if (!err) location.reload()
    return err
  }
  function download(filename: string, text: string) {
    try {
      if (!exportText(filename, text)) return false
      notify('Exported ' + filename)
      return true
    } catch (e) {
      const msg = message(e)
      notify(msg)
      window.alert('Could not save the file. ' + msg)
      return false
    }
  }
  function navigate(p: Page, selection?: string) {
    if (p !== 'vision') setOfferTheme(false)
    if (p === 'daily') {
      if (selection && validDay(selection)) setDate(selection)
    } else if (selection) setSelected((s) => ({ ...s, [p]: selection }))
    else if (
      p === 'monthly' &&
      !selected.monthly &&
      latest.current.plans.some((p) => p.layer === 'monthly' && p.managed) &&
      !workingMonth(latest.current, monthOf(now))
    ) {
      edit((w) => {
        ensureMonth(w, monthOf(now), iso(clock))
      })
    }
    setPage(p)
    scroller.current?.scrollTo({ top: 0 })
  }
  function completeSetup(plans: Plan[], day?: string) {
    // Show the newly filled sheets, not a previously selected import. The tour
    // follows the actual tabs and never writes a second copy of these entries.
    if (plans.length) {
      refreshPlans((n) => n + 1)
      setSelected((old) => {
        const next = { ...old }
        for (const p of plans) next[p.layer] = p.id
        return next
      })
    }
    if (day) setDate(day)
    close()
    if (data.welcome) {
      navigate('vision')
      setTour(true)
    } else {
      setTour(false)
      navigate(plans[0]?.layer ?? (day ? 'daily' : page), plans[0]?.id ?? day)
    }
  }
  const showTheme = offerTheme && !data.welcome && data.theme === 'light'
  const showWindows = startup?.offer && !data.welcome && !tour && !showTheme
  const active =
    page === 'daily'
      ? undefined
      : (data.plans.find((p) => p.layer === page && p.id === selected[page]) ??
        data.plans.find((p) => p.layer === page && p.draft !== undefined) ??
        (page === 'monthly' ? workingMonth(data, monthOf(now)) : undefined) ??
        data.plans.find((p) => p.layer === page)!)
  return (
    <PlannerContext.Provider
      value={{ now, clock, date, data, edit, navigate, notify, download, guide: () => open('guide') }}
    >
      <div className={`layout ${docked ? 'timer-docked' : ''}`}>
        <TopBar page={page} open={open} status={status} />
        {(tour || showTheme || showWindows) && !docked && !error && (
          <div className="planner-intro no-print">
            {tour && <PlannerTour key={page} page={page} close={() => setTour(false)} />}
            {showTheme && <Appearance close={() => setOfferTheme(false)} />}
            {showWindows && <WindowsSetup startup={startup} invitation />}
          </div>
        )}
        <main ref={scroller}>
          <div className="content">
            {error && (
              <div className="save-error">
                <ErrorLine error={`Changes not saved. ${error}`} />
                <div className="actions">
                  <button onClick={save}>Retry</button>
                  <button onClick={() => open('files')}>
                    <Download />
                    Backups
                  </button>
                  <button
                    onClick={() => {
                      if (
                        window.confirm(
                          'Discard unsaved changes and reopen the file on disk? Export a backup first to keep your changes.',
                        )
                      ) {
                        dirty.current = false
                        location.reload()
                      }
                    }}
                  >
                    Discard & reopen
                  </button>
                </div>
              </div>
            )}
            <ReviewAlerts open={() => open('reviews')} paused={!!panel || !!tour || docked} />
            <div className={page === 'daily' ? 'day-canvas' : 'plan-canvas'}>
              {page === 'daily' ? (
                <div className="day-content">
                  <DayHeading open={open} />
                  <Daily />
                </div>
              ) : (
                <Plans
                  key={`${active!.id}:${guideRevision}`}
                  layer={page}
                  plan={active!}
                  saveFailed={!!error}
                />
              )}
              <Pomodoro visible={page === 'daily'} docked={docked} onDock={setDocked} canDock={!error} />
            </div>
          </div>
        </main>
        {panel === 'guide' && (
          <Guide firstRun={data.welcome} close={finishGuide} onComplete={completeSetup} />
        )}
        {panel === 'help' && (
          <Help
            close={close}
            open={open}
            startup={startup}
            replay={() => {
              startup?.dismiss()
              close()
              navigate('vision')
              setTour(true)
            }}
          />
        )}
        {panel === 'focus' && <FocusHistory close={close} />}
        {panel === 'journal' && <Journal close={close} />}
        {panel === 'reviews' && <Reviews close={close} page={page} />}
        {panel === 'phone' && <ExportDay close={close} />}
        {panel === 'files' && <Files path={initial.path} close={close} replace={replace} />}
        {toast && (
          <div className="toast" role="status">
            <Check />
            {toast.text}
            {toast.undo && (
              <button
                onClick={() => {
                  toast.undo?.()
                  toastState(undefined)
                }}
              >
                Undo
              </button>
            )}
            <IconButton name="Dismiss message" onClick={() => toastState(undefined)}>
              <X />
            </IconButton>
          </div>
        )}
      </div>
    </PlannerContext.Provider>
  )
}

function Boot() {
  const [workspace, setWorkspace] = useState(() => initial.current ?? (initial.error ? null : blank()))
  const [error, setError] = useState(initial.error)
  function recover(w: Workspace) {
    const err = persist(w, 'recover')
    if (err) setError(err)
    else setWorkspace(w)
    return err
  }
  if (workspace) return <App workspace={workspace} />
  return (
    <div className="rescue card">
      <Logo />
      <h1>Recover your workspace</h1>
      <ErrorLine error={error} />
      <p>
        Autosave is paused. Your file has not been replaced. Retry opening it or load a backup before
        continuing.
      </p>
      <button onClick={() => location.reload()}>Retry opening</button>
      {initial.recovery && (
        <button className="primary" onClick={() => recover(initial.recovery!)}>
          Use previous saved copy
        </button>
      )}
      <Restore replace={recover} />
      <button
        onClick={() => {
          if (confirm('Replace the unreadable workspace with a new, empty one?')) recover(blank())
        }}
      >
        Start a new workspace
      </button>
    </div>
  )
}
class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    return this.state.failed ? (
      <div className="rescue card">
        <h1>The planner couldn’t display this view.</h1>
        <p>Reopen your last saved workspace. Unsaved changes may be lost.</p>
        <button onClick={() => location.reload()}>Reopen</button>
      </div>
    ) : (
      this.props.children
    )
  }
}
createRoot(document.getElementById('root')!).render(
  <Boundary>
    <Boot />
  </Boundary>,
)
