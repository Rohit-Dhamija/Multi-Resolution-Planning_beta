'use strict'

const { app, BrowserWindow, dialog, Menu, screen, session } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const { fileURLToPath } = require('node:url')
const { createStorage, writeAtomic } = require('./storage.cjs')
const { createWindowsStartup, isolatedLaunch } = require('./startup.cjs')

const name = 'Multi-Resolution Planning'
const dist = path.join(__dirname, '..', 'dist')
const entry = path.join(dist, 'index.html')
const icon = path.join(dist, 'icon.png')
const mac = process.platform === 'darwin'
let mainWindow

// Windows caches the taskbar icon by app ID. Never share it with the stock Electron executable.
const desktopId = 'org.multiresolutionplanning.planner'
const appId = !app.isPackaged ? `${desktopId}.dev` : isolatedLaunch(app) ? `${desktopId}.test` : desktopId
const windowsStartup = createWindowsStartup(app, desktopId, name)
// Toast registration can use both the shell identity and the application name.
const windowsTest = process.platform === 'win32' && app.commandLine.hasSwitch('test-type')
app.setName(windowsTest ? `${name} (Test)` : name)
if (process.platform === 'win32') app.setAppUserModelId(appId)
// Keep profiles independent of release numbers, installation paths and display name changes.
// An explicit Electron profile (e.g. the isolated desktop test) takes priority.
if (!app.commandLine.hasSwitch('user-data-dir')) {
  const base = (process.platform === 'win32' && process.env.LOCALAPPDATA) || app.getPath('appData')
  const local = path.join(base, app.isPackaged ? 'MultiResolutionPlanning' : 'MultiResolutionPlanning-Dev')
  fs.mkdirSync(local, { recursive: true })
  app.setPath('userData', local)
  app.setPath('sessionData', local)
}
app.enableSandbox()
app.commandLine.appendSwitch('disable-background-networking')
app.commandLine.appendSwitch('disable-component-update')

function within(directory, file) {
  const relative = path.relative(directory, file)
  return relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative)
}

function bundledFile(url) {
  try {
    const parsed = new URL(url)
    if (parsed.protocol !== 'file:' || parsed.host || parsed.search) return null
    const file = fileURLToPath(parsed)
    if (!within(dist, file)) return null
    // Chromium and Node can differ in the case of Windows drive letters.
    return path.relative(entry, file) === '' ? entry : file
  } catch {
    return null
  }
}

function secureSession(ses) {
  // Allowlist local resources, not protocols to block. This also denies HTTP(S),
  // WebSocket handshakes and file requests outside the packaged renderer.
  ses.webRequest.onBeforeRequest(({ method, url, resourceType }, done) => {
    const file = bundledFile(url)
    const inline = (resourceType === 'image' || resourceType === 'font') && url.startsWith('data:')
    const allowed =
      method === 'GET' &&
      resourceType !== 'subFrame' &&
      (resourceType === 'mainFrame' ? file === entry : file !== null || inline)
    done({ cancel: !allowed })
  })
  // Only the bundled planner's top-level document can enter user-initiated
  // fullscreen. Automatic fullscreen and display capture remain denied.
  const allow = (contents, permission, details) =>
    permission === 'fullscreen' &&
    contents === mainWindow?.webContents &&
    details.isMainFrame &&
    bundledFile(details.requestingUrl) === entry
  ses.setPermissionCheckHandler((contents, permission, _origin, details) =>
    allow(contents, permission, details),
  )
  ses.setPermissionRequestHandler((contents, permission, reply, details) =>
    reply(allow(contents, permission, details)),
  )
  ses.setDevicePermissionHandler(() => false)
  ses.setDisplayMediaRequestHandler((_request, reply) => reply(null))
  ses.on('will-download', (event) => event.preventDefault())
}

const extensions = new Set(['.json', '.html', '.tex', '.txt'])
const deviceName = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i

function exportFile(win, filename, content) {
  if (typeof filename !== 'string' || typeof content !== 'string')
    throw new Error('Expected a filename and text.')
  const base = path.win32.basename(filename) // Handles both slash styles on every OS.
  const ext = path.extname(base).toLowerCase()
  if (!extensions.has(ext)) throw new Error('Unsupported export extension.')
  const stem = base
    .slice(0, -ext.length)
    .replace(/[^\p{L}\p{N} _.-]/gu, '_')
    .replace(/^[. ]+|[. ]+$/g, '')
  const chosen = dialog.showSaveDialogSync(win, {
    defaultPath: (stem && !deviceName.test(stem) ? stem : 'planning') + ext,
    filters: [{ name: ext.slice(1).toUpperCase(), extensions: [ext.slice(1)] }],
    properties: ['createDirectory', 'showOverwriteConfirmation', 'dontAddToRecent'],
  })
  if (!chosen) return false

  // Dialog filters are advisory on some platforms. Never accept a renderer path.
  if (
    !path.isAbsolute(chosen) ||
    /^[\\/]{2}/.test(chosen) ||
    path.extname(chosen).toLowerCase() !== ext ||
    /:/.test(path.basename(chosen)) ||
    deviceName.test(path.basename(chosen))
  ) {
    throw new Error(`Choose a local ${ext} file.`)
  }
  const folder = fs.realpathSync(path.dirname(chosen))
  if (within(fs.realpathSync(app.getPath('userData')), folder) || within(app.getAppPath(), folder)) {
    throw new Error('Choose a location outside the application and its private storage.')
  }
  writeAtomic(chosen, content)
  return true
}

function bindDesktop(win) {
  const contents = win.webContents
  const store = createStorage(app.getPath('userData'))
  function bind(channel, action) {
    contents.ipc.on(channel, (event, ...args) => {
      try {
        const frame = event.senderFrame
        if (
          event.sender !== contents ||
          !frame ||
          frame !== contents.mainFrame ||
          bundledFile(frame.url) !== entry
        ) {
          throw new Error('Only the planner window may access storage.')
        }
        event.returnValue = action(...args)
      } catch (error) {
        event.returnValue =
          channel === 'planner:load' ? { data: null, path: '', error: error.message } : error.message
      }
    })
  }
  bind('planner:load', store.load)
  bind('planner:save', store.save)
  bind('planner:windowsStartup', windowsStartup)
  bind('planner:export', (filename, content) => exportFile(win, filename, content))
  // Never put personal task text or review notes on the lock screen.
  function notify(body) {
    // Defer native toast initialization so isolated tests can stub it before use.
    const { Notification } = require('electron')
    if (!Notification.isSupported()) return false
    const toast = new Notification({ title: name, body, icon })
    toast.on('click', () => {
      if (!win.isDestroyed()) openWindow()
    })
    toast.show()
    return true
  }
  // Only fixed, generic planning prompts may reach the lock screen.
  const prompts = new Map([
    ['vision', 'Plan the next quarter'],
    ['projects', 'Plan next month'],
    ['monthly', 'Plan the rest of the month'],
    ['daily', 'Plan tomorrow'],
  ])
  bind('planner:remind', (count, layer) => {
    if (!Number.isSafeInteger(count) || count < 1 || (layer !== undefined && !prompts.has(layer)))
      return false
    return notify(count === 1 ? (prompts.get(layer) ?? 'Time to plan') : `${count} plan reminders`)
  })
  bind(
    'planner:timerEnded',
    (focus) =>
      typeof focus === 'boolean' &&
      notify(focus ? 'Focus interval complete. Time for a break!' : 'Break complete. Time to focus!'),
  )
  let previous
  bind('planner:dockTimer', (on) => {
    if (typeof on !== 'boolean' || win.isFullScreen()) return false
    if (on && !previous) {
      const { x, y, width, height } = screen.getDisplayMatching(win.getBounds()).workArea
      previous = {
        bounds: win.getNormalBounds(),
        maximized: win.isMaximized(),
        minimum: win.getMinimumSize(),
        zoom: contents.getZoomLevel(),
      }
      if (previous.maximized) win.unmaximize()
      win.setMinimumSize(160, 320)
      win.setMaximizable(false)
      contents.setZoomLevel(0)
      win.setBounds({ x: x + width - 188, y, width: 188, height })
      win.setAlwaysOnTop(true)
    } else if (!on && previous) {
      win.setAlwaysOnTop(false)
      win.setMaximizable(true)
      win.setMinimumSize(...previous.minimum)
      win.setBounds(previous.bounds)
      contents.setZoomLevel(previous.zoom)
      if (previous.maximized) win.maximize()
      previous = undefined
    }
    return true
  })
}

function openWindow() {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore()
    if (!mainWindow.webContents.isLoadingMainFrame()) mainWindow.show()
    mainWindow.focus()
    return
  }
  const { width, height } = screen.getPrimaryDisplay().workAreaSize
  const win = new BrowserWindow({
    title: name,
    width: Math.min(width, 1440),
    height: Math.min(height, 950),
    minWidth: 860,
    minHeight: 610,
    backgroundColor: '#f7f8fa',
    show: false,
    ...(fs.existsSync(icon) ? { icon } : {}),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      nodeIntegrationInSubFrames: false,
      webviewTag: false,
      webSecurity: true,
      navigateOnDragDrop: false,
      // Local review alarms and the focus countdown also run when minimized.
      backgroundThrottling: false,
      spellcheck: false,
      devTools: false,
    },
  })
  if (process.platform === 'win32') {
    // The shell needs an icon resource outside the ASAR before the first show.
    const args = app.isPackaged ? [] : [app.getAppPath()]
    if (app.commandLine.hasSwitch('user-data-dir')) args.push(`--user-data-dir=${app.getPath('userData')}`)
    win.setAppDetails({
      appId,
      appIconPath: app.isPackaged ? process.execPath : path.join(app.getAppPath(), 'assets', 'icon.ico'),
      relaunchCommand: [process.execPath, ...args].map((arg) => `"${arg}"`).join(' '),
      relaunchDisplayName: name,
    })
  }
  mainWindow = win
  const contents = win.webContents
  contents.setWindowOpenHandler(() => ({ action: 'deny' }))
  contents.setWebRTCIPHandlingPolicy('disable_non_proxied_udp')
  // Restore, retry and conflict recovery reload the bundled planner. Blocking that
  // reload would leave the old editor live over the newly restored file.
  for (const event of ['will-navigate', 'will-frame-navigate']) {
    contents.on(event, (request) => {
      if (!request.isMainFrame || request.url !== contents.getURL() || bundledFile(request.url) !== entry)
        request.preventDefault()
    })
  }
  for (const event of ['will-redirect', 'will-attach-webview']) {
    contents.on(event, (request) => request.preventDefault())
  }
  contents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown' || input.alt || input.isComposing || !(input.control || (mac && input.meta)))
      return
    const step = { '+': 1, '=': 1, '-': -1, _: -1, 0: 0 }[input.key]
    if (typeof step !== 'number') return
    // Let the Day view observe Ctrl/Cmd+0 to reset its local scale too.
    if (step !== 0) event.preventDefault()
    contents.setZoomLevel(step === 0 ? 0 : contents.getZoomLevel() + step)
  })
  bindDesktop(win)
  win.once('ready-to-show', () => win.show())
  win.once('closed', () => {
    mainWindow = null
  })
  win.loadFile(entry).catch((error) => {
    if (win.isDestroyed()) return
    dialog.showErrorBox(name, error.message)
    app.quit()
  })
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', openWindow)
  app.on('window-all-closed', () => {
    if (!mac) app.quit()
  })
  app.whenReady().then(() => {
    // macOS requires native edit roles for standard Command-key editing.
    Menu.setApplicationMenu(
      mac
        ? Menu.buildFromTemplate([
            { label: name, submenu: [{ role: 'close' }, { role: 'quit' }] },
            {
              label: 'Edit',
              submenu: ['undo', 'redo', 'cut', 'copy', 'paste', 'pasteAndMatchStyle', 'selectAll'].map(
                (role) => ({ role }),
              ),
            },
          ])
        : null,
    )
    secureSession(session.defaultSession)
    app.on('activate', openWindow)
    openWindow()
  })
}
