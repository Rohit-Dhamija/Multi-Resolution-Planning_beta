import { addDayTask } from './dayActions.mjs'
import { _electron as electron } from 'playwright-core'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

// Supply a packaged executable to verify the actual distribution instead of dev Electron.
const packaged = process.argv[2]
const executablePath = packaged ? path.resolve(packaged) : createRequire(import.meta.url)('electron')
// On macOS the temporary directory is a symlink. Match Electron’s canonical path.
const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'mrp-desktop-test-')))
const profile = path.join(base, 'profile')
const file = path.join(profile, 'workspace.json')
const args = ['--user-data-dir=' + profile, '--test-type', ...(packaged ? [] : [process.cwd()])]
const network = []
const errors = []
let app, win
async function launch() {
  app = await electron.launch({ executablePath, args, timeout: 120000 })
  win = await app.firstWindow({ timeout: 30000 })
  // Even probing native notification support can register a Windows shortcut.
  // Replace the lazy import in this test process only, on every launch.
  await app.evaluate(() => {
    const Module = process.getBuiltinModule('node:module')
    const main = Object.values(Module._cache).find((m) => /[\\/]electron[\\/]main\.cjs$/.test(m.filename))
    if (!main) throw Error('Cannot isolate the planner notification module')
    const original = main.require.bind(main)
    globalThis.alerts = []
    class Notification {
      static isSupported() {
        return true
      }
      constructor({ title, body }) {
        this.title = title
        this.body = body
      }
      on() {}
      show() {
        globalThis.alerts.push({ title: this.title, body: this.body })
      }
    }
    main.require = (id) => (id === 'electron' ? { Notification } : original(id))
  })
  win.setDefaultTimeout(12000)
  win.on('pageerror', (e) => errors.push(e.message))
  win.on('request', (r) => {
    if (!/^(file:|data:)/.test(r.url())) network.push(r.url())
  })
  await win.waitForLoadState('domcontentloaded')
  assert.equal(await app.evaluate(({ app }) => app.getPath('userData')), profile)
  assert.equal(await win.evaluate(() => typeof globalThis.require), 'undefined')
  assert.ok(await win.evaluate(() => Boolean(window.plannerDesktop)))
  // Even a packaged build must not manage startup from a --user-data-dir profile.
  const startup = await win.evaluate(() => window.plannerDesktop.windowsStartup?.() ?? 'unavailable')
  assert.equal(startup, 'unavailable')
  const prefs = await app.evaluate(({ BrowserWindow }) => {
    const { contextIsolation, sandbox, nodeIntegration } =
      BrowserWindow.getAllWindows()[0].webContents.getLastWebPreferences()
    return { contextIsolation, sandbox, nodeIntegration }
  })
  assert.deepEqual(prefs, { contextIsolation: true, sandbox: true, nodeIntegration: false })
}
async function close() {
  if (app) {
    await app.close()
    app = null
  }
}
async function restart() {
  await close()
  await launch()
}
const button = (name) => win.getByRole('button', { name, exact: true })
const field = (name) => win.getByLabel(name, { exact: true })
const saved = () => win.getByText('Saved locally', { exact: true }).waitFor()
const storage = () => JSON.parse(fs.readFileSync(file, 'utf8'))
async function expectExamples(visible) {
  const chart = win.locator('.chart-card')
  const examples = win.locator('.plan-examples')
  await chart.waitFor()
  if (!visible) return assert.equal(await examples.count(), 0)
  await examples.waitFor()
  const box = await examples.boundingBox()
  assert.ok(box.y + box.height <= (await chart.boundingBox()).y, 'Examples belong above the editable chart')
}
async function toggleExamples(show) {
  await saved()
  const before = storage()
  await button('Help').click()
  assert.equal(await win.getByText('Windows startup & pinning').count(), 0)
  const help = win.locator('dialog .help-start')
  const see = help.getByRole('button', { name: /^See Example Goals/ })
  const hide = help.getByRole('button', { name: /^Hide Example Goals/ })
  await (show ? see : hide).click()
  await (show ? hide : see).waitFor()
  await button('Done').click()
  await expectExamples(show)
  await saved()
  assert.deepEqual(storage(), before)
}
async function target(name) {
  // Supply a save-dialog choice outside the profile. Real preload/IPC and file writer still run.
  const out = path.join(base, name)
  await app.evaluate(({ dialog }, out) => {
    dialog.showSaveDialogSync = () => out
  }, out)
  return out
}
try {
  await launch()
  const result = await win.evaluate(() => [
    ...['daily', 'monthly', 'projects', 'vision'].map((layer) => window.plannerDesktop.remind(1, layer)),
    window.plannerDesktop.timerEnded(true),
    window.plannerDesktop.remind('private note'),
    window.plannerDesktop.remind(1, 'private note'),
  ])
  assert.deepEqual(result, [true, true, true, true, true, false, false])
  const alerts = await app.evaluate(() => globalThis.alerts)
  assert.equal(alerts.length, 5)
  assert.deepEqual(
    alerts.slice(0, 4).map((alert) => alert.body),
    ['Plan tomorrow', 'Plan the rest of the month', 'Plan next month', 'Plan the next quarter'],
  )
  assert.match(alerts[4].body, /break/)
  console.log('PASS: only fixed planning and Pomodoro prompts reach the mock notification boundary')
  assert.equal(await win.title(), 'Multi-Resolution Planning')
  await button('Not now').waitFor()
  await expectExamples(true)
  await saved()
  const welcome = storage()
  assert.equal(welcome.welcome, true)
  await restart()
  await button('Not now').waitFor()
  await expectExamples(true)
  assert.deepEqual(storage(), welcome)
  await button('Not now').click()
  await button('Keep light mode').click()
  assert.equal(await win.locator('.planner-intro').count(), 0)
  await expectExamples(true)
  await saved()
  const skipped = storage()
  for (const show of [false, true]) {
    await toggleExamples(show)
    for (const tab of ['Short-term projects', 'Monthly plan']) {
      await button(tab).click()
      await expectExamples(show)
    }
    await restart()
    await expectExamples(show)
    assert.deepEqual(storage(), skipped)
  }
  await button('Day plan').click()
  assert.equal(await win.locator('.plan-examples').count(), 0)
  console.log('PASS: examples survive Welcome and Help changes across desktop restarts without editing plans')
  fs.mkdirSync('build', { recursive: true })
  const dateTime = await win.locator('.day-stepper time').getAttribute('datetime')
  const time = async (hhmm) => {
    await win.clock.setFixedTime(new Date(`${dateTime}T${hhmm}:00`))
    await win.evaluate(() => window.dispatchEvent(new Event('focus')))
  }
  await time('08:00')
  await button('Start focus').click()
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].maximize())
  await win.waitForFunction(() => innerWidth > 1000)
  await button('Pin timer').click()
  await win.waitForFunction(() => innerWidth < 300)
  assert.equal(
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isAlwaysOnTop()),
    true,
  )
  await button('Pause focus').click()
  const autoStart = win.getByRole('checkbox', { name: 'Auto-start', exact: true })
  assert.equal(await autoStart.isChecked(), false)
  assert.ok((await autoStart.boundingBox()).y < (await button('Back to plan').boundingBox()).y)
  await autoStart.check()
  await button('Reset interval').click()
  await button('Start focus').click()
  await win.screenshot({ path: 'build/desktop-pomodoro.png' })
  await time('08:25')
  await button('Pause break').waitFor()
  assert.equal(await win.locator('.timer-face strong').innerText(), '05:00')
  await win.screenshot({ path: 'build/desktop-break.png' })
  await time('08:30')
  await button('Pause focus').waitFor()
  assert.equal(await win.locator('.timer-face strong').innerText(), '25:00')
  await button('Skip interval').click()
  await button('Start break').waitFor()
  await button('Back to plan').click()
  await win.waitForFunction(() => innerWidth > 650)
  assert.equal(
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isAlwaysOnTop()),
    false,
  )
  await saved()
  assert.deepEqual(storage().tasks, [])
  assert.deepEqual(storage().days, {})
  console.log('PASS: desktop corner Pomodoro restores the planner without writing focus hours')
  await addDayTask(win, 'Desktop restart probe')
  await saved()
  assert.equal(storage().tasks[0].title, 'Desktop restart probe')
  await field('Deep work hours for Desktop restart probe').fill('1.25')
  await win.keyboard.press('ControlOrMeta+d')
  await saved()
  assert.equal(await win.locator('.day-stepper time').getAttribute('datetime'), dateTime)
  const logged = storage().tasks
  assert.equal(logged.filter((t) => !t.meal).length, 1)
  await button('Desktop restart probe').click()
  await win.keyboard.press('ControlOrMeta+d')
  await saved()
  const duplicate = storage().tasks[1]
  assert.equal(duplicate.title, logged[0].title)
  assert.notEqual(duplicate.id, logged[0].id)
  assert.equal(duplicate.hours, undefined)
  assert.equal(duplicate.copiedFrom, undefined)
  assert.equal(duplicate.place, logged[0].place)
  await win.keyboard.press('ControlOrMeta+z')
  await saved()
  assert.deepEqual(storage().tasks, logged)
  await button('Plan tomorrow').click()
  await saved()
  const tasks = storage().tasks.filter((t) => !t.meal)
  assert.equal(tasks.length, 2)
  assert.equal(storage().tasks.filter((t) => t.meal).length, 4)
  assert.equal(tasks[1].hours, undefined)
  assert.equal(tasks[1].copiedFrom, tasks[0].id)
  await button('Previous day').click()
  assert.equal(await field('Deep work hours for Desktop restart probe').inputValue(), '1.25')
  await field('Daily Note').fill('Clear skies')
  await field('Daily Note color').selectOption('blue')
  await button('Monthly plan').click()
  await button('Switch to dark charts').click()
  const zoom = () =>
    app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.getZoomLevel())
  const beforeZoom = await zoom()
  const editable = win.locator('.chart-card')
  await editable.locator('.timeline-scroll').hover()
  await win.keyboard.down('Control')
  await win.mouse.wheel(0, -160)
  await win.keyboard.up('Control')
  await win.waitForFunction(
    () =>
      parseInt(document.querySelector('.chart-card .zoom-controls button:nth-child(2)').textContent) > 100,
  )
  assert.equal(await zoom(), beforeZoom)
  await editable.getByRole('button', { name: /Reset zoom/ }).click()
  await button('New task').click()
  await field('Activity name').fill('Demonstration')
  const editor = win.locator('dialog')
  await editor.getByRole('button', { name: 'New group', exact: true }).click()
  await field('Group name').fill('Practice sessions')
  await button('Violet').click()
  await button('Add activity').last().click()
  await editable.locator('.mark').first().waitFor()
  const chart = await target('test.tex')
  await button('Export .tex').click()
  await saved()
  assert.match(fs.readFileSync(chart, 'utf8'), /\\ganttbar\{Demonstration\}/)
  await button('Save snapshot').click()
  await button('Save snapshot').last().click()
  await saved()
  assert.equal(storage().snapshots.length, 1)
  if (process.platform === 'darwin') {
    await app.evaluate(({ BrowserWindow }) => {
      const w = BrowserWindow.getAllWindows()[0]
      globalThis.transitions = []
      for (const event of [
        'enter-full-screen',
        'leave-full-screen',
        'enter-html-full-screen',
        'leave-html-full-screen',
      ])
        w.on(event, () => globalThis.transitions.push(event))
    })
  }
  await button('Full screen').click()
  await win.locator('.chart-expanded.reading').waitFor()
  await win.waitForFunction(() => document.fullscreenElement?.classList.contains('plans'))
  // macOS transitions to a new Space asynchronously; wait for the native transition too.
  if (process.platform === 'darwin') {
    await app.evaluate(({ BrowserWindow }) => {
      const w = BrowserWindow.getAllWindows()[0]
      if (globalThis.transitions.includes('enter-full-screen')) return
      return new Promise((resolve, reject) => {
        const timeout = setTimeout(
          () => reject(Error('Native screen transition: ' + globalThis.transitions)),
          8000,
        )
        w.once('enter-full-screen', () => {
          clearTimeout(timeout)
          resolve()
        })
      })
    })
  }
  await win.locator('.inline-history .snapshot').waitFor()
  fs.mkdirSync('build', { recursive: true })
  await win.screenshot({ path: 'build/desktop-reader.png' })
  await button('Show tools').click()
  await button('Exit full screen').click()
  await win.locator('.chart-expanded').waitFor({ state: 'detached' })
  await win.waitForFunction(() => !document.fullscreenElement)
  await button('Day plan').click()
  if (process.platform === 'darwin')
    console.log('Native transitions:', await app.evaluate(() => globalThis.transitions))
  const html = await target('phone.html')
  await button('Export day').click()
  await button('Save day file').click()
  assert.ok(fs.readFileSync(html, 'utf8').includes('Desktop restart probe'))
  // Include a frozen day as well as a chart, its group, and recurring reminders.
  const day = tasks[0].place
  await win.clock.setFixedTime(new Date(`${day}T10:00:00`))
  await win.evaluate(() => window.dispatchEvent(new Event('focus')))
  await button('Plan reminders').click()
  await editor.getByRole('combobox', { name: 'Repeat' }).selectOption('once')
  await field('Time').fill('09:00')
  await button('Add reminder').click()
  await button('Mark planned').click()
  await button('Done').click()
  await saved()
  const backups = win.getByRole('dialog', { name: 'Backup & restore' })
  const openBackups = () => win.getByRole('button', { name: /^Backups/ }).click()
  await openBackups()
  const backup = await target('backup.json')
  await backups.getByRole('button', { name: 'Export backup' }).click()
  const exported = JSON.parse(fs.readFileSync(backup, 'utf8'))
  assert.deepEqual(exported, storage())
  assert.equal(exported.chartTheme, 'dark')
  assert.equal(exported.snapshots[0].groups[0].color, 'violet')
  assert.equal(exported.daySnapshots[0].noteColor, 'blue')
  assert.equal(exported.daySnapshots[0].tasks[0].hours, '1.25')
  assert.equal(exported.reviews.length, 4)
  await button('Done').click()
  await field('Daily Note').fill('After the backup')
  await field('Daily Note color').selectOption('red')
  await field('Deep work hours for Desktop restart probe').fill('2.75')
  await saved()
  const changed = storage()
  assert.equal(changed.days[day].note, 'After the backup')
  assert.equal(changed.tasks[0].hours, '2.75')
  await button('Long-term vision').click()
  await expectExamples(true)
  await openBackups()
  const chooseBackup = async (filename) => {
    const picker = win.waitForEvent('filechooser')
    await button('Restore backup').click()
    await (await picker).setFiles(filename)
  }
  const invalid = path.join(base, 'incomplete.json')
  fs.writeFileSync(invalid, JSON.stringify({ ...exported, plans: [] }), { flag: 'wx' })
  await chooseBackup(invalid)
  await backups.getByRole('alert').waitFor()
  assert.equal(await button('Replace workspace').count(), 0)
  assert.deepEqual(storage(), changed)
  // A replacement character in a valid JSON string could silently corrupt a restored note.
  const malformed = path.join(base, 'malformed.json')
  const bytes = Buffer.from(JSON.stringify(exported))
  const note = bytes.indexOf('Clear skies')
  assert.ok(note >= 0)
  bytes[note] = 0xff
  fs.writeFileSync(malformed, bytes, { flag: 'wx' })
  await chooseBackup(malformed)
  await backups.getByRole('alert').waitFor()
  assert.equal(await button('Replace workspace').count(), 0)
  assert.deepEqual(storage(), changed)
  await chooseBackup(backup)
  await backups.getByRole('heading', { name: 'Replace this workspace?' }).waitFor()
  assert.deepEqual(storage(), changed)
  await button('Cancel').click()
  await button('Restore backup').waitFor()
  await expectExamples(true)
  assert.deepEqual(storage(), changed)
  await chooseBackup(backup)
  await Promise.all([win.waitForEvent('domcontentloaded'), button('Replace workspace').click()])
  await button('New vision').waitFor()
  await expectExamples(false)
  assert.deepEqual(storage(), exported)
  assert.deepEqual(
    JSON.parse(fs.readFileSync(path.join(profile, 'workspace.previous.json'), 'utf8')),
    changed,
  )
  await button('Day plan').click()
  assert.equal(
    await field('Daily Note').inputValue(),
    'Clear skies',
    'the editor must reopen the restored copy',
  )
  await restart()
  await button('Switch to light charts').waitFor()
  await expectExamples(false)
  assert.deepEqual(storage(), exported)
  await button('Monthly plan').click()
  await button('Collapse group Practice sessions').first().waitFor()
  await button('Demonstration').waitFor()
  await button('Day plan').click()
  assert.equal(await field('Daily Note').inputValue(), 'Clear skies')
  assert.equal(await field('Daily Note color').inputValue(), 'blue')
  assert.equal(await field('Deep work hours for Desktop restart probe').inputValue(), '1.25')
  assert.deepEqual(storage(), exported)
  console.log(
    'PASS: real desktop backup, invalid file rejection, cancel, confirmed restore and full equality after restart',
  )
  // The legacy desktop workspace below predates the local examples preference.
  await win.evaluate(() => localStorage.removeItem('multi-resolution-planning.ui.example-goals'))
  await field('Daily Note').fill('A final keystroke before closing')
  await win.evaluate(() => window.close())
  await win.waitForEvent('close', { timeout: 5000 }).catch(() => assert.ok(win.isClosed()))
  await close()
  assert.equal(storage().days[day].note, 'A final keystroke before closing')
  const retained = fs.readdirSync(profile).filter((name) => name.startsWith('workspace.before-restore-'))
  assert.equal(retained.length, 1)
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(profile, retained[0]), 'utf8')), changed)
  console.log('PASS: Desktop is isolated; disk saves, TeX, backup, phone export and close flush verified')
  // Start with a v3 outline where the parent and its child both own time entries.
  const legacy = { ...storage(), version: 3 }
  const step = { id: 'step', kind: 'task', title: 'Read', done: false, note: '', hours: '1', steps: [] }
  const parent = {
    ...step,
    id: 'parent',
    kind: 'toggle',
    title: 'Book',
    hours: '0.5',
    place: day,
    steps: [step],
  }
  legacy.tasks.push(parent)
  legacy.daySnapshots[0].tasks.push(parent)
  const original = Buffer.from(JSON.stringify(legacy, null, 2) + '\r\n')
  fs.writeFileSync(file, original)
  await launch()
  await expectExamples(false)
  await button('Day plan').click()
  await field('Desktop restart probe').waitFor()
  await field('Daily Note').fill('First edit after format upgrade')
  await saved()
  const upgraded = storage()
  assert.equal(upgraded.version, 4)
  assert.deepEqual(upgraded.daySnapshots, legacy.daySnapshots)
  const migrated = upgraded.tasks.find((task) => task.id === parent.id)
  assert.equal(migrated.hours, undefined)
  assert.equal(migrated.steps.length, 2)
  assert.equal(migrated.steps[0].hours, parent.hours)
  assert.equal(migrated.steps[0].done, true)
  assert.deepEqual(migrated.steps[1], step)
  const prior = fs.readdirSync(profile).filter((name) => name.startsWith('workspace.before-upgrade-'))
  assert.equal(prior.length, 1)
  assert.deepEqual(fs.readFileSync(path.join(profile, prior[0])), original)
  console.log(
    'PASS: v3 startup upgrades live entries on first save, retaining frozen reviews and original bytes',
  )
  await button('Monthly plan').click()
  await button('History').click()
  assert.equal(await win.locator('.snapshot .mark').count(), 1)
  await button('Back to plan').click()
  // Verify that the file picker can read data chosen by the user even with network access denied.
  await win.locator('input[type=file]').setInputFiles(chart)
  await win.locator('dialog').getByRole('button', { name: 'Import plan', exact: true }).click()
  await saved()
  assert.equal(storage().plans[0].source, fs.readFileSync(chart, 'utf8'))
  await toggleExamples(true)
  await button('Day plan').click()
  fs.mkdirSync('build', { recursive: true })
  await win.screenshot({ path: 'build/desktop.png' })
  await close()
  fs.writeFileSync(file, '{corrupted on purpose')
  await launch()
  await button('Use previous saved copy').waitFor()
  assert.equal(fs.readFileSync(file, 'utf8'), '{corrupted on purpose')
  await button('Use previous saved copy').click()
  await expectExamples(false)
  await button('Day plan').click()
  await field('Desktop restart probe').waitFor()
  assert.ok(fs.readdirSync(profile).some((n) => n.startsWith('workspace.damaged-')))
  assert.equal(storage().version, 4)
  const recovered = storage()
  await restart()
  await expectExamples(false)
  assert.deepEqual(storage(), recovered)
  await button('Short-term projects').click()
  await button('New project').click()
  await field('Group name').fill('Colour check')
  const originalV4 = fs.readFileSync(file)
  await win.locator('dialog input[type=color]').evaluate((el) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, '#13a69a')
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await win.getByText(/Version 1.0.0 won’t open/).waitFor()
  assert.deepEqual(fs.readFileSync(file), originalV4)
  await button('Create group').click()
  await saved()
  const custom = storage()
  assert.equal(custom.version, 5)
  const copies = fs
    .readdirSync(profile)
    .filter((n) => n.startsWith('workspace.before-upgrade-') && !prior.includes(n))
  assert.equal(copies.length, 1)
  assert.deepEqual(fs.readFileSync(path.join(profile, copies[0])), originalV4)
  await openBackups()
  const customFile = await target('custom-color.mrp.json')
  await button('Export backup').click()
  assert.deepEqual(JSON.parse(fs.readFileSync(customFile, 'utf8')), custom)
  await chooseBackup(backup)
  await Promise.all([win.waitForEvent('domcontentloaded'), button('Replace workspace').click()])
  await button('New vision').waitFor()
  assert.deepEqual(storage(), { ...exported, version: 5 })
  await openBackups()
  await chooseBackup(customFile)
  await Promise.all([win.waitForEvent('domcontentloaded'), button('Replace workspace').click()])
  await button('New vision').waitFor()
  await button('Short-term projects').click()
  await button('Edit group Colour check').waitFor()
  assert.deepEqual(storage(), custom)
  assert.equal(await win.locator('.plan-examples').count(), 0)
  console.log('PASS: custom color upgrade retains exact v4, restores v4 and v5 backups without examples')
  // Reloading the bundled app must not allow navigation to other local files.
  const denied = await app.evaluate(({ BrowserWindow }) => {
    const contents = BrowserWindow.getAllWindows()[0].webContents
    return new Promise((resolve) => {
      const timeout = setTimeout(() => resolve(false), 5000)
      contents.once('will-frame-navigate', (event) => {
        clearTimeout(timeout)
        resolve(event.defaultPrevented)
      })
      void contents.executeJavaScript("location.assign('icon.png')")
    })
  })
  assert.equal(denied, true)
  await close()
  assert.deepEqual(errors, [])
  assert.deepEqual(network, [])
  console.log(
    'PASS: Restart, chart history, no external renderer requests, corruption recovery with original retained',
  )
} finally {
  if (win && !win.isClosed() && process.platform === 'darwin') {
    console.log(
      'Window status:',
      await app.evaluate(({ BrowserWindow }) => ({
        transitions: globalThis.transitions,
        fullscreen: BrowserWindow.getAllWindows()[0].isFullScreen(),
      })),
    )
    console.log(
      'Document status:',
      await win.evaluate(() => {
        const bounds = document.querySelector('button[data-page=daily]')?.getBoundingClientRect()
        const hit =
          bounds && document.elementFromPoint(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2)
        return {
          fullscreen: !!document.fullscreenElement,
          width: innerWidth,
          height: innerHeight,
          hit: hit?.outerHTML.slice(0, 120),
        }
      }),
    )
  }
  if (win && !win.isClosed()) {
    console.log('Errors', errors)
    console.log(
      'Last page',
      await win
        .locator('body')
        .innerText({ timeout: 1500 })
        .catch(() => ''),
    )
  }
  await close()
}
