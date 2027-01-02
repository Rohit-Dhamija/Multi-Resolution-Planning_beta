import { longDate } from './calendar.ts'
import type { Layer } from './horizons.ts'
import { type Block, type Page, type Workspace, decode, workspaceVersion } from './workspace.ts'

type Loaded = { data: string | null; path: string; error?: string; recovery?: string }
declare global {
  interface Window {
    plannerDesktop?: {
      load(): Loaded
      save(json: string, recover?: boolean, restore?: boolean): string | null
      exportFile(filename: string, content: string): boolean
      remind?(count: number, layer?: Page): boolean
      dockTimer?(on: boolean): boolean
      timerEnded?(wasFocus: boolean): boolean
      windowsStartup?(enabled?: boolean): 'on' | 'off' | 'disabled' | 'error' | 'unavailable'
    }
  }
}
const key = 'multi-resolution-planning.workspace'
const previous = `${key}.previous`
const beforeUpgrade = `${key}.before-upgrade.5`
// A display choice for this profile, never part of a workspace or backup.
const examplesKey = 'multi-resolution-planning.ui.example-goals'
export function rememberExamples(visible: boolean) {
  try {
    localStorage.setItem(examplesKey, visible ? 'shown' : 'hidden')
  } catch {
    // A full store may still allow removing a previously enabled preference.
    if (!visible) {
      try {
        localStorage.removeItem(examplesKey)
      } catch {
        // Storage may be disabled. The in-memory toggle still works.
      }
    }
  }
}
export function loadExamples(fresh: boolean) {
  try {
    const value = localStorage.getItem(examplesKey)
    if (value !== null) return value === 'shown'
  } catch {
    return fresh
  }
  // A blank workspace autosaves even if the user closes the welcome prompt.
  if (fresh) rememberExamples(true)
  return fresh
}

const dayZoomKey = 'multi-resolution-planning.ui.day-zoom'
const planZoomKey = (layer: Layer) => `multi-resolution-planning.ui.plan-zoom.${layer}`
export const dayZoomRange = { min: 80, max: 125 }
export const planZoomRange = { min: 50, max: 125 }
function loadZoom(name: string, range: { min: number; max: number }) {
  try {
    const value = Number(localStorage.getItem(name))
    if (Number.isInteger(value) && value >= range.min && value <= range.max) return value
  } catch {
    // Local preferences may be unavailable even when the desktop workspace is writable.
  }
  return 100
}
function rememberZoom(name: string, value: number) {
  try {
    localStorage.setItem(name, String(value))
  } catch {
    // Keep the current scale for this session.
  }
}
export const loadDayZoom = () => loadZoom(dayZoomKey, dayZoomRange)
export const rememberDayZoom = (value: number) => rememberZoom(dayZoomKey, value)
export const loadPlanZoom = (layer: Layer) => loadZoom(planZoomKey(layer), planZoomRange)
export const rememberPlanZoom = (layer: Layer, value: number) => rememberZoom(planZoomKey(layer), value)

let lastWebValue: string | null = null
let webLoadError: string | undefined
let profileVersion: number | undefined
export function readStore(): Loaded {
  try {
    if (window.plannerDesktop) return window.plannerDesktop.load()
    lastWebValue = localStorage.getItem(key)
    const stored: Loaded = {
      data: lastWebValue,
      path: 'This browser profile, for this file',
      recovery: localStorage.getItem(previous) ?? undefined,
    }
    if (stored.data === null && stored.recovery !== undefined)
      stored.error = 'The workspace is missing, but a previous copy is available.'
    return stored
  } catch (e) {
    return { data: null, path: 'Storage unavailable', error: message(e) }
  }
}
export function persist(data: Workspace, mode: 'save' | 'restore' | 'recover' = 'save'): string | null {
  try {
    if (profileVersion !== undefined && profileVersion > 5)
      return 'This workspace uses a newer format. Open it with a newer version of the planner.'
    const version = workspaceVersion(data, profileVersion)
    const next = JSON.stringify({ ...data, version })
    const recover = mode === 'recover'
    if (window.plannerDesktop) {
      const error = window.plannerDesktop.save(next, recover, mode === 'restore')
      if (!error) profileVersion = version
      return error
    }
    if (webLoadError && !recover) return webLoadError
    if (localStorage.getItem(key) !== lastWebValue)
      return 'Another window changed this workspace. Export your copy before reloading.'
    if (lastWebValue !== null && lastWebValue !== next) {
      if (recover) localStorage.setItem(`${key}.damaged.${Date.now()}`, lastWebValue)
      else {
        // Retain the original outside rotation. Reuse it on retry if the primary write ran out of space.
        if (version === 5 && profileVersion !== 5) {
          const retained = localStorage.getItem(beforeUpgrade)
          if (retained !== lastWebValue) {
            const copy = retained === null ? beforeUpgrade : `${beforeUpgrade}.${crypto.randomUUID()}`
            localStorage.setItem(copy, lastWebValue)
          }
        }
        localStorage.setItem(previous, lastWebValue)
      }
    }
    localStorage.setItem(key, next)
    lastWebValue = next
    profileVersion = version
    webLoadError = undefined
    return null
  } catch (e) {
    return message(e)
  }
}
export function loadWorkspace() {
  const stored = readStore()
  let current: Workspace | undefined,
    recovery: Workspace | undefined,
    error = stored.error
  if (!error && stored.data !== null) {
    try {
      current = decode(stored.data)
    } catch (e) {
      error = message(e)
    }
  }
  if (!window.plannerDesktop) webLoadError = error
  if (error && stored.recovery) {
    try {
      recovery = decode(stored.recovery)
    } catch {
      /* still offer manual backup import */
    }
  }
  profileVersion = current?.version ?? recovery?.version
  if (error && stored.data !== null) {
    // A rejected schema can still identify an upgraded or unsupported primary.
    // Don't let recovery from an older copy silently downgrade that profile.
    try {
      const version = JSON.parse(stored.data)?.version
      if (Number.isInteger(version)) profileVersion = version
    } catch {
      /* unreadable primary: retain the recovery copy's format */
    }
  }
  const fresh = stored.data === null && stored.recovery === undefined && !error
  return { current, error, path: stored.path, recovery, fresh, version: profileVersion }
}
export const message = (e: unknown) => (e instanceof Error ? e.message : String(e))
export function exportText(filename: string, data: string) {
  if (window.plannerDesktop) return window.plannerDesktop.exportFile(filename, data)
  const href = URL.createObjectURL(
    new Blob([data], {
      type: filename.endsWith('.html') ? 'text/html;charset=utf-8' : 'text/plain;charset=utf-8',
    }),
  )
  const link = document.createElement('a')
  link.href = href
  link.download = filename
  link.click()
  setTimeout(() => URL.revokeObjectURL(href), 30000)
  return true
}
function html(text: string) {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}
function mobileTask(t: Block, historical = false): string {
  const past = historical || !!t.moved
  const line =
    t.kind === 'heading'
      ? `<h2>${html(t.title)}</h2>`
      : t.kind === 'note' || (past && !t.done)
        ? `<div>${html(t.title)}</div>`
        : `<div><span>${t.done ? '☑' : '☐'}</span><span>${html(t.title)}</span></div>`
  return `<section>${t.moved ? `<small>Moved</small>` : ''}${line}${t.note ? `<p>${html(t.note)}</p>` : ''}${t.steps.map((s) => `<aside>${mobileTask(s, past)}</aside>`).join('')}</section>`
}
// No scripts, attachments, matrix, journal, focus record or other days in a phone copy.
export function mobileDay(workspace: Workspace, date: string) {
  const title = longDate(date)
  const items = workspace.tasks.filter((t) => t.place === date)
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'unsafe-inline';base-uri 'none';form-action 'none'"><title>${html(title)} • Day plan</title><style>
    body{margin:32px auto;padding:0 20px;max-width:42rem;font:17px/1.5 system-ui,sans-serif;color:#183538;background:#f9faf8;overflow-wrap:anywhere}small{color:#33645e}h1{font-size:1.7rem;line-height:1.2}h2{font-size:1rem;margin:1.8em 0 .4em}section{border-top:1px solid #c7d5d2;padding:12px 0;break-inside:avoid}div{display:flex;gap:.7em}p,aside{font-size:.94rem;color:#415b59;margin:.45em 0 0 1.7em}p{white-space:pre-wrap}</style></head>
    <body><small>DAY PLAN · READ ONLY</small><h1>${html(title)}</h1>${items.map((t) => mobileTask(t)).join('') || '<p>No tasks planned.</p>'}</body></html>`
}
