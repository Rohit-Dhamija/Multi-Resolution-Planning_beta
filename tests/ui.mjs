import { addDayTask, daySlot } from './dayActions.mjs'
// The optional positional argument is the path to a locally built single-file app.
import { chromium } from 'playwright-core'
import { mkdirSync, readFileSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'

const browser = await chromium.launch({
  channel: process.env.MRP_BROWSER || (process.platform === 'win32' ? 'msedge' : 'chrome'),
})
const page = await browser.newPage({
  viewport: { width: 1440, height: 920 },
  colorScheme: 'light',
  acceptDownloads: true,
})
const file = pathToFileURL(resolve(process.argv[2] || 'dist/index.html')).href
const errors = [],
  requests = []
page.setDefaultTimeout(6000)
page.on('pageerror', (e) => errors.push(e.message))
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text().slice(0, 240))
})
page.on('request', (r) => {
  if (!/^(file|data|blob):/.test(r.url())) requests.push(r.url())
})
const button = (name, root = page) => root.getByRole('button', { name, exact: true })
const click = (name, root) => button(name, root).click()
const label = (name, root = page) => root.getByLabel(name, { exact: true })
const field = (name) => label(name, page.locator('dialog'))
const dialog = page.locator('dialog')
const chart = page.locator('.chart-card')
const preview = page.locator('.plan-examples')
const shot = (name) => page.screenshot({ path: `build/${name}.png`, animations: 'disabled' })
const saved = () => page.getByText('Saved locally', { exact: true }).waitFor()
const store = () =>
  page.evaluate(() => JSON.parse(localStorage.getItem('multi-resolution-planning.workspace')))
const add = async (name, value) => {
  await label(name).fill(value)
  await label(name).press('Enter')
}
async function exported(action, encoding = 'utf8') {
  const [download] = await Promise.all([page.waitForEvent('download'), action()])
  return readFileSync(await download.path(), encoding)
}
async function sourceEdit(text) {
  const editor = chart.locator('.cm-content')
  await editor.click()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.insertText(text)
}
async function checkWidth() {
  const info = await page.evaluate(() =>
    [document.scrollingElement, document.querySelector('main')].map((el) => [el.clientWidth, el.scrollWidth]),
  )
  for (const [client, full] of info)
    assert.ok(full - client <= 1, `Unexpected horizontal overflow ${client} vs ${full}`)
}
async function importFigure(path, name) {
  await chart.locator('input[type=file]').setInputFiles(path)
  await field('Plan name').fill(name)
  await click('Import plan', dialog)
  await dialog.waitFor({ state: 'hidden' })
  await saved()
}
async function barEdit() {
  await chart.locator('.mark').first().click()
  const slot = field('Start')
  const current = Number(await slot.inputValue())
  await slot.selectOption(String(current + 1))
  await click('Save changes', dialog)
  await saved()
}
mkdirSync('build', { recursive: true })
try {
  await page.clock.setFixedTime(new Date('2027-01-01T10:30:00'))
  await page.goto(file)
  await click('Not now')
  await preview.waitFor()
  await click('Day plan')
  await daySlot(page).waitFor()
  await page.evaluate(() => document.fonts.ready)
  await shot('first')
  await checkWidth()
  await click('Plan tomorrow')
  await addDayTask(page, 'Outline a trip')
  await click('Edit Outline a trip')
  await field('Notes').fill('Check train times & cost')
  await click('Add a step', dialog)
  await field('Step 1').fill('Compare routes')
  await click('Save changes', dialog)
  await click('Collapse Outline a trip')
  await click('Expand Outline a trip')
  await label('Compare routes').check()
  await label('Outline a trip').check()
  await click('Add task after Lunch')
  await field('Task').fill('Leave the afternoon free')
  await field('Notes').fill('Keep time open after lunch')
  await click('Add task', dialog)
  await click('Expand Eisenhower matrix')
  await add('Add to Important & urgent', 'Send invitation')
  await add('Add to Important, not urgent', 'Practice')
  await add('Add to Urgent, not important', 'Arrange delivery')
  await add('Add to Neither urgent nor important', 'Watch later')
  await page
    .locator('.both')
    .getByRole('button', { name: /Move to day plan/ })
    .click()
  await page.locator('.focus-log').click()
  await label('Other deep work hours').fill('3.5')
  await click('Done', dialog)
  await label('Daily Note').fill('Some personal reflections')
  await saved()
  await shot('day')
  const tomorrow = (await store()).tasks[0].place
  assert.equal((await store()).days[tomorrow].focus, '3.5')
  await click('Previous day')
  assert.equal(await label('Outline a trip').count(), 0)
  assert.equal(await label('Practice').count(), 1)
  await click('Help')
  await dialog.locator('summary').filter({ hasText: 'Daily Note' }).click()
  await click('Daily journal', dialog)
  await dialog.getByRole('button', { name: /Outline a trip/ }).click()
  assert.ok(await label('Outline a trip').isChecked())
  await click('Export day')
  const html = await exported(() => click('Save day file', dialog))
  assert.ok(
    html.includes('Check train times &amp; cost') &&
      html.includes('Compare routes') &&
      html.includes('Keep time open after lunch') &&
      html.includes('Send invitation'),
  )
  assert.ok(!html.includes('Practice') && !html.includes('Some personal reflections'))
  await page.reload()
  await click('Day plan')
  await click('Next day')
  assert.equal(await label('Daily Note').inputValue(), 'Some personal reflections')
  assert.ok(await label('Outline a trip').isChecked())
  await click('Plan reminders')
  const repeat = dialog.getByRole('combobox', { name: 'Repeat' })
  assert.equal(await repeat.inputValue(), 'daily')
  await repeat.selectOption('once')
  await field('Time').fill('10:00')
  await field('Note (optional)').fill('Look back')
  await click('Add reminder', dialog)
  await click('Done', dialog)
  await page.getByText('1 due', { exact: true }).waitFor()
  await click('Plan reminders 1 due')
  await click('Mark planned', dialog)
  await click('Done', dialog)
  console.log('PASS: Daily plan, matrix, steps, focus, journal, reload, phone export and review reminder')

  await click('Long-term vision')
  await click('New vision')
  for (const title of ['Take a trip', 'Book trains', 'Trip research', 'Compare tickets']) {
    await dialog.locator('input[name=entry]').fill(title)
    await click(title === 'Compare tickets' ? 'See my plan' : 'Next', dialog)
  }
  await click('Day plan')
  await label('Compare tickets').waitFor()
  await saved()
  assert.equal((await store()).plans.length, 3)
  await click('Long-term vision')
  await chart.locator('.mark').first().waitFor()
  await click('Short-term projects')
  await chart.locator('.mark').first().waitFor()
  await click('Monthly plan')
  await label('Month', chart).fill('2028-02')
  await click('Open month', chart)
  assert.equal(await chart.locator('.slots').nth(1).locator('span').count(), 29)
  await click('New task')
  await field('Activity name').fill('Research & planning')
  await page.locator('dialog select').last().selectOption('16')
  await click('Add activity', dialog)
  await click('Milestone', chart)
  await field('Label (optional)').fill('Checkpoint')
  await page.locator('dialog select').first().selectOption('12')
  await click('Add milestone', dialog)
  await click('Plan settings', chart)
  await click('Today line', dialog)
  assert.ok(await field('Follow today automatically').isChecked())
  assert.equal(await field('Position').count(), 0)
  await dialog.getByRole('combobox', { name: 'Today color' }).selectOption('teal')
  await click('Save changes', dialog)
  assert.equal(await chart.locator('.today-line').count(), 0)
  await click('Save snapshot')
  await field('What changed? (optional)').fill('Original schedule')
  await click('Save snapshot', dialog)
  await saved()
  const original = (await store()).snapshots[0].source
  assert.ok(original.includes('Research \\& planning'))
  assert.doesNotMatch(original, /\btoday\s*=/, 'never invent a Today line outside the displayed month')
  assert.match(original, /today rule[^\n]*teal/)
  await barEdit()
  const mark = chart.locator('.mark').first()
  // Keep the drag path clear of the temporary snapshot confirmation at the bottom.
  await mark.evaluate((el) => el.scrollIntoView({ block: 'center' }))
  await mark.hover()
  const box = await mark.boundingBox()
  const x = box.x + box.width / 2,
    y = box.y + box.height / 2
  const slotWidth = (await mark.locator('..').boundingBox()).width / 29
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 2 * slotWidth, y, { steps: 8 })
  await page.mouse.up()
  await saved()
  assert.match((await store()).plans[0].source, /\{4\}\{18\}/)
  await click('Table', chart)
  await chart.locator('.chart-table').waitFor()
  await click('Timeline', chart)
  await click('LaTeX', chart)
  const changed = (await store()).plans[0].source.replace('planning', 'writing')
  await sourceEdit(changed)
  await click('Apply & view', chart)
  await chart.getByText('Research & writing', { exact: true }).first().waitFor()
  await saved()
  await page.getByText('Original schedule').waitFor()
  assert.equal(await chart.count(), 1)
  assert.equal(await page.locator('.history.inline-history .snapshot').count(), 1)
  await click('History')
  assert.equal((await store()).snapshots[0].source, original)
  await click('Open as copy')
  await saved()
  assert.equal((await store()).plans[0].source, original)
  await click('LaTeX', chart)
  await sourceEdit('Incomplete source')
  await chart.getByText(/No ganttchart found/).waitFor()
  await saved()
  await page.reload()
  await click('Monthly plan')
  await chart.getByText(/No ganttchart found/).waitFor()
  await click('Discard draft', chart)
  await click('Discard', dialog)
  await click('Timeline', chart)
  await preview.waitFor()
  await saved()
  assert.equal((await store()).plans[0].source, original)
  console.log(
    'PASS: Guided setup, all horizons, leap-year chart, markers, drag, form and source edits, history, invalid draft recovery',
  )

  await page.locator('button.local').click()
  const backup = await exported(() => click('Export backup', dialog))
  assert.deepEqual(JSON.parse(backup), await store())
  await click('Done', dialog)
  await click('Day plan')
  await addDayTask(page, 'Temporary edit')
  await saved()
  await page.locator('button.local').click()
  const input = dialog.locator('input[type=file]')
  await input.setInputFiles({ name: 'invalid.json', mimeType: 'application/json', buffer: Buffer.from('{') })
  await dialog.getByRole('alert').waitFor()
  assert.ok((await store()).tasks.some((t) => t.title === 'Temporary edit'))
  await input.setInputFiles({
    name: 'backup.json',
    mimeType: 'application/json',
    buffer: Buffer.from(backup),
  })
  await click('Replace workspace', dialog)
  await button('New vision').waitFor()
  assert.equal(await preview.count(), 0, 'Restoring a backup turns off example goals')
  await click('Day plan')
  await daySlot(page).waitFor()
  assert.deepEqual(await store(), JSON.parse(backup))
  console.log('PASS: Export, invalid-file rejection, explicit restore and full workspace equality')
  for (const [width, height] of [
    [1280, 720],
    [1010, 685],
    [860, 630],
    [390, 844],
  ]) {
    await page.setViewportSize({ width, height })
    await checkWidth()
    await shot(`daily-${width}`)
  }
  await page.setViewportSize({ width: 1470, height: 930 })
  for (const [layer, name, marks, rules, dividers] of [
    ['Short-term projects', 'cloud-orchard', 3, 1, 0],
    ['Monthly plan', 'moon-pears', 2, 0, 1],
  ]) {
    const path = fileURLToPath(new URL(`./fixtures/${name}.tex`, import.meta.url))
    const input = readFileSync(path)
    await click(layer)
    await importFigure(path, name)
    assert.equal((await store()).plans[0].source, input.toString('utf8'))
    assert.equal(await chart.locator('.mark').count(), marks)
    assert.equal(await chart.locator('.milestone-line').count(), rules)
    assert.equal(await chart.locator('.divider').count(), dividers)
    assert.equal(await chart.locator('.today-line').count(), 1)
    await checkWidth()
    await shot(`import-${name}`)
    await barEdit()
    assert.notEqual((await store()).plans[0].source, input.toString('utf8'))
    await click('Undo chart edit', chart)
    await saved()
    const output = await exported(() => click('Export .tex', chart), null)
    assert.deepEqual(output, input)
    await click('LaTeX', chart)
    await chart.locator('.cm-content').waitFor()
    await shot(`source-${name}`)
    await click('Timeline', chart)
    console.log(`PASS: ${layer} import, GUI edit, undo and byte-identical export`)
  }
  await click('Switch to dark mode')
  await click('Switch to dark charts', chart)
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark')
  assert.equal(await page.locator('.plans').getAttribute('data-chart-theme'), 'dark')
  await shot('dark')
  await click('Switch to light charts', chart)
  await click('Switch to light mode')
  await page.setViewportSize({ width: 390, height: 844 })
  await checkWidth()
  await shot('mobile-chart')
  await page.setViewportSize({ width: 1440, height: 900 })
  assert.deepEqual(requests, [])
  assert.deepEqual(errors, [])
  console.log('PASS: No external page requests or console errors')
} catch (e) {
  console.error('UI:', errors, 'requests:', requests)
  console.error(e)
  await shot('ui-failure').catch(() => {})
  throw e
} finally {
  await browser.close()
}
