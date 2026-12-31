import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const browser = await chromium.launch({
  channel: process.env.MRP_BROWSER || (process.platform === 'win32' ? 'msedge' : 'chrome'),
})
const page = await browser.newPage({ viewport: { width: 1366, height: 768 } })
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
page.setDefaultTimeout(6000)
const url = pathToFileURL(resolve('dist/index.html')).href
const key = 'multi-resolution-planning.workspace'
const store = () => page.evaluate((k) => JSON.parse(localStorage.getItem(k)), key)
const btn = (name, scope = page) => scope.getByRole('button', { name, exact: true })
const dialog = page.locator('dialog')
const input = (name, scope = page) => scope.getByLabel(name, { exact: true })
const saved = () => page.getByText('Saved locally', { exact: true }).waitFor()
const task = async (title) => {
  const field = input('Add a task')
  await field.fill(title)
  await field.press('Enter')
}
const upload = async (text) =>
  page
    .locator('input[type=file]')
    .setInputFiles({ name: 'Provided.tex', mimeType: 'text/plain', buffer: Buffer.from(text) })
mkdirSync('build', { recursive: true })
try {
  await page.clock.setFixedTime(new Date('2027-01-01T10:30:00'))
  await page.goto(url)
  await btn('Not now').click()
  await btn('Day plan').click()
  await task('Pack lunch')
  await task('Read')
  await task('Water plants')
  await task('Walk')
  await btn('Edit Walk').click()
  await dialog.getByRole('combobox', { name: 'Keep in' }).selectOption('both')
  await btn('Save changes', dialog).click()
  await page
    .locator('.both')
    .getByRole('button', { name: /Move to day plan/ })
    .click()
  await btn('Undo').click()
  assert.equal(await page.locator('.both .task-label').innerText(), 'Walk')
  await page
    .locator('.both')
    .getByRole('button', { name: /Move to day plan/ })
    .click()
  await saved()
  assert.deepEqual(
    (await store()).tasks.map((t) => t.title),
    ['Pack lunch', 'Read', 'Water plants', 'Lunch', 'Dinner', 'Walk'],
  )
  await btn('Edit Walk').click()
  await btn('Up', dialog).click()
  await saved()
  assert.deepEqual(
    (await store()).tasks.map((t) => t.title),
    ['Pack lunch', 'Read', 'Water plants', 'Lunch', 'Walk', 'Dinner'],
  )
  const hours = input('Deep work hours for Walk')
  await hours.fill('7.5')
  await hours.blur()
  await hours.focus()
  await hours.pressSequentially('25')
  assert.equal(await hours.getAttribute('aria-invalid'), 'true')
  await hours.blur()
  await saved()
  assert.equal(await hours.inputValue(), '7.5')
  assert.equal((await store()).tasks.find((t) => t.title === 'Walk').hours, '7.5')
  await input('Deep work hours for Read').fill('0.5')
  await page.locator('.task:has(.task-label:text-is("Read")) .grip').dragTo(page.locator('.urgent h3'))
  await page.locator('.plan-card').getByText(/Moved/).waitFor()
  await saved()
  assert.equal(await page.locator('.hours-total').innerText(), '8 h')
  const moved = (await store()).tasks.find((t) => t.title === 'Read' && t.place === 'urgent')
  assert.ok(moved && !moved.hours, 'the matrix copy must not take the logged time')
  const quadrant = page.locator('.both')
  for (const name of ['Visible parent', 'Hidden completed', 'Child']) {
    const entry = input('Add to Important & urgent')
    await entry.fill(name)
    await entry.press('Enter')
  }
  // The checked matrix row disappears immediately, before a check() postcondition can read it.
  await input('Hidden completed').click()
  await input('Hidden completed').waitFor({ state: 'detached' })
  await btn('Edit Child').click()
  await btn('Indent', dialog).click()
  await input('Visible parent', quadrant).check()
  assert.ok(await input('Child', quadrant.locator('.task-details')).isVisible())
  await btn('Collapse Visible parent').click()
  assert.equal(await input('Child', quadrant).count(), 0)
  await page.getByTitle('Open calendar').click()
  await input('Choose a date').fill('9999-12-31')
  await btn('Go', dialog).click()
  await task('Last possible day')
  assert.ok(await btn('Next day').isDisabled())
  assert.ok(await btn('Plan next day').isDisabled())
  await page.getByTitle('Open calendar').click()
  await btn('Today', dialog).click()
  await saved()
  await page.reload()
  await btn('Plan reminders').click()
  await dialog.getByRole('combobox', { name: 'Repeat' }).selectOption('monthly')
  await input('Note (optional)', dialog).fill('Calendar check')
  await input('Time', dialog).fill('10:00')
  await btn('Add reminder', dialog).click()
  await btn('Mark planned', dialog).click()
  await saved()
  const reminder = (await store()).reviews.find((r) => r.note === 'Calendar check')
  assert.ok(reminder.date > reminder.repetition.anchor)
  await btn('Stop repeating', dialog.locator('.reviews > div').filter({ hasText: 'Calendar check' })).click()
  await btn('Done').click()
  console.log(
    'PASS: Reorder, undo to original position, drag across lists, terminal calendar date and repeat reminders',
  )

  await btn('Short-term projects').click()
  await upload('\\input{other-file}')
  await dialog.getByRole('alert').waitFor()
  await page.keyboard.press('Escape')
  const source =
    '﻿' +
    String.raw`\begin{ganttchart}[today=3]{1}{10}
\gantttitlelist{1,...,10}{1} \\
\ganttbar{A}{1}{3} \ganttbar{}{6}{10} \\
\ganttbar{B}{4}{6}
\end{ganttchart}`.replaceAll('\n', '\r\n')
  await upload(source)
  await btn('Import plan', dialog).click()
  await saved()
  assert.equal((await store()).plans[0].source, source)
  await page.locator('.mark').first().click()
  await btn('Delete', dialog).click()
  await btn('Delete', dialog).click()
  await saved()
  assert.ok((await store()).plans[0].source.includes('\\ganttbar{A}{6}{10}'))
  await page.locator('.chart-rows .chart-label').first().hover()
  await btn('Add interval to A').click()
  await dialog.locator('select').first().selectOption('7')
  await btn('Add another interval', dialog).click()
  await dialog.getByRole('alert').waitFor()
  await dialog.locator('select').first().selectOption('1')
  await dialog.locator('select').last().selectOption('2')
  await btn('Add another interval', dialog).click()
  const handle = page.locator('.mark [data-handle="end"]').last()
  const rect = await handle.boundingBox()
  const width = (await page.locator('.row-tracks .track').last().boundingBox()).width
  await page.mouse.move(rect.x + rect.width / 2, rect.y + 8)
  await page.mouse.down()
  await page.mouse.move(rect.x + rect.width / 2 + width / 10, rect.y + 8, { steps: 5 })
  await page.mouse.up()
  await saved()
  assert.ok((await store()).plans[0].source.includes('\\ganttbar{B}{4}{7}'))
  await btn('Plan settings').click()
  await btn('Add divider', dialog).click()
  await btn('Plan settings').click()
  await btn('Today line', dialog).click()
  await btn('Hide line', dialog).click()
  await btn('LaTeX').click()
  await page.locator('.cm-content').click()
  await page.keyboard.press('ControlOrMeta+End')
  await page.keyboard.insertText(' % saved')
  await page.keyboard.press('ControlOrMeta+Enter')
  await page.locator('.cm-content').waitFor({ state: 'hidden' })
  await saved()
  const text = (await store()).plans[0].source
  assert.ok(text.endsWith(' % saved') && !text.includes('today=') && text.includes('\r\n'))
  await btn('Plan settings').click()
  await btn('Archive plan', dialog).click()
  await btn('Archive plan', dialog).click()
  await btn('History').click()
  assert.equal(await page.locator('.snapshot .mark').count(), 3)
  console.log(
    'PASS: Missing master references, UTF-8 and CRLF, interval identity, overlap feedback, resize, keyboard apply and archiving',
  )

  // Simulate a new change in another browser tab and require an explicit choice.
  await btn('Day plan').click()
  await saved()
  const external = await store()
  external.tasks[0].title = 'External change'
  await page.evaluate(([k, t]) => localStorage.setItem(k, t), [key, JSON.stringify(external)])
  await btn('Long-term vision').click()
  await btn('Full screen').click()
  await btn('Show tools').click()
  await btn('Plan settings').click()
  await btn('Add divider', dialog).click()
  await btn('Discard & reopen').waitFor()
  await page.locator('.chart-expanded').waitFor({ state: 'detached' })
  await page.waitForFunction(() => !document.fullscreenElement)
  assert.ok(await btn('Full screen').isDisabled())
  assert.equal((await store()).tasks[0].title, 'External change')
  page.once('dialog', (d) => d.accept())
  await btn('Discard & reopen').click()
  await btn('Day plan').click()
  await input('External change').waitFor()
  const valid = await store()
  await page.evaluate(
    ([k, good]) => {
      localStorage.setItem(k + '.previous', JSON.stringify(good))
      localStorage.setItem(k, JSON.stringify({ ...good, version: 5 }))
    },
    [key, valid],
  )
  await page.reload()
  await btn('Use previous saved copy').click()
  await btn('Day plan').click()
  await input('External change').waitFor()
  assert.deepEqual(await store(), valid)
  assert.deepEqual(await page.evaluate((k) => JSON.parse(localStorage.getItem(k + '.previous')), key), valid)
  await page.evaluate((k) => localStorage.removeItem(k), key)
  await page.reload()
  await btn('Use previous saved copy').waitFor()
  assert.equal(await store(), null)
  await btn('Use previous saved copy').click()
  await btn('Day plan').waitFor()
  assert.deepEqual(await store(), valid)
  assert.deepEqual(errors, [])
  console.log(
    'PASS: Stale edits never overwrite unseen changes and failed-schema recovery retains the valid backup',
  )
} catch (e) {
  console.error(errors, e)
  await page.screenshot({ path: 'build/flow-failure.png' }).catch(() => {})
  throw e
} finally {
  await browser.close()
}
