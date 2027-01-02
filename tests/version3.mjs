import { strict as assert } from 'node:assert'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright-core'

const app = await chromium.launch({
  channel: process.env.MRP_BROWSER || (process.platform === 'win32' ? 'msedge' : 'chrome'),
})
const page = await app.newPage({ viewport: { width: 1512, height: 939 } })
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
page.on('request', (r) => {
  if (!/^(file:|blob:|data:)/.test(r.url())) errors.push(r.url())
})
page.setDefaultTimeout(8000)
const button = (name, root = page) => root.getByRole('button', { name, exact: true })
const click = (name, root) => button(name, root).click()
const label = (name, root = page) => root.getByLabel(name, { exact: true })
const dialog = page.locator('dialog')
const chart = page.locator('.chart-card')
const saved = () => page.locator('button.local').getByText('Saved locally', { exact: true }).waitFor()
const store = async () => {
  await saved()
  return page.evaluate(() => JSON.parse(localStorage.getItem('multi-resolution-planning.workspace')))
}
const plan = async (layer) => (await store()).plans.find((p) => p.layer === layer)
const time = async (value) => {
  await page.clock.setFixedTime(new Date(value))
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
}
const shot = async (name) => {
  await page.mouse.move(2, 2)
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: `build/v3-${name}.png`, animations: 'disabled' })
}
async function addInterval(group, name, start, end, progress) {
  await click(`Add activity to ${group}`, chart)
  await label('Activity name', dialog).fill(name)
  await label('Start', dialog).selectOption(String(start))
  await label('End', dialog).selectOption(String(end))
  if (progress !== undefined) await label('Progress (%) · optional', dialog).fill(String(progress))
  await click('Add activity', dialog)
}
const marker = async (root) => root.locator('.today-line').evaluate((el) => el.style.left)
async function dragMilestone(target, units, delta, expected, release = 'drop') {
  const line = chart.locator('.milestone-line')
  const caption = chart.locator('.guide-label:not(.today-label) button')
  const handle = target === 'line' ? chart.locator('.milestone-hit') : caption
  await handle.scrollIntoViewIfNeeded()
  const rect = await handle.boundingBox()
  const x = rect.x + rect.width / 2
  const y = rect.y + (target === 'line' ? 3 : rect.height / 2)
  const step = (await chart.locator('.chart-headers').boundingBox()).width / units
  const before = await plan('vision')
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + delta * step, y, { steps: 5 })
  for (const element of [line, caption])
    assert.equal(await element.getAttribute('data-slot'), String(expected))
  assert.deepEqual(await plan('vision'), before, 'a drag preview is not a save')
  if (release === 'cancel') await page.keyboard.press('Escape')
  if (release === 'return') await page.mouse.move(x, y)
  await page.mouse.up()
  assert.equal(await dialog.count(), 0)
  const after = await plan('vision')
  if (release === 'drop') {
    assert.equal(after.source, before.source.replace('{Interview}{8}', `{Interview}{${expected}}`))
    await page.keyboard.press('ControlOrMeta+z')
  }
  assert.deepEqual(await plan('vision'), before)
  assert.equal(await line.getAttribute('data-slot'), '8')
}
mkdirSync('build', { recursive: true })
try {
  await page.clock.setFixedTime(new Date('2027-01-17T14:59:00'))
  await page.goto(pathToFileURL(resolve('dist/index.html')).href)
  await click('Long-term Goal')
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'light')
  for (const entry of [
    'Choose a new role',
    'Assemble a portfolio',
    'Prepare two samples',
    'Write an introduction',
  ]) {
    await dialog.locator('input[name=entry]').fill(entry)
    if (entry === 'Choose a new role') {
      assert.equal(await label('Through', dialog).inputValue(), '2029-12')
      // Keep this activity in the first year for the clipping test below.
      await label('Through', dialog).fill('2027-12')
    }
    if (entry === 'Assemble a portfolio') {
      assert.equal(
        await label('Which objective does this support?', dialog).locator('option:checked').innerText(),
        'Choose a new role',
      )
      await click('Violet', dialog)
      await shot('guided-project')
    } else if (entry === 'Choose a new role')
      await label('Your long-term goal (optional)', dialog).fill('Career')
    else if (entry === 'Prepare two samples')
      assert.equal(await label('Which project does this support? (optional)', dialog).inputValue(), '')
    else assert.equal(await dialog.locator('.group-picker').count(), 0)
    await click(entry === 'Write an introduction' ? 'See my plan' : 'Next', dialog)
  }
  await page.locator('[data-tour=vision]').waitFor()
  await button('Keep light mode').waitFor()
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'light')
  await shot('theme-choice')
  await click('Try dark mode')
  await click('Short-term projects')
  await click('Monthly plan')
  await click('Day plan')
  await click('Skip tour')
  await page.getByRole('checkbox', { name: 'Write an introduction', exact: true }).waitFor()
  await button('Add subtask to Write an introduction').waitFor()
  const initial = await store()
  assert.equal(initial.tasks[0].kind, 'task')
  assert.equal(initial.plans.length, 4, 'a month starting on January 17 continues on the February page')
  assert.match(initial.plans[2].source, /\{Prepare two samples\}\{17\}\{31\}/)
  assert.match(initial.plans[3].source, /\{Prepare two samples\}\{1\}\{16\}/)
  assert.match(initial.plans[0].source, /\{Choose a new role\}\{1\}\{12\}/)
  assert.equal(initial.reviews.length, 4)
  assert.equal(initial.welcome, false)
  assert.equal(initial.plans[0].groups[0].name, 'Career')
  assert.deepEqual(initial.plans[0].groups[0].rows, [0])
  assert.deepEqual(
    initial.plans[1].groups.map(({ name, color, rows }) => [name, color, rows]),
    [['Choose a new role', 'violet', [0]]],
  )
  assert.equal(initial.plans[2].groups, undefined)
  assert.deepEqual(
    initial.tasks.map((t) => t.title),
    ['Write an introduction', 'Lunch', 'Dinner'],
  )
  const selected = page.locator('.day-stepper time')
  assert.match(await selected.innerText(), /17/)
  await click('Next day')
  assert.equal(await selected.getAttribute('datetime'), '2027-01-18')
  assert.match(await selected.innerText(), /18/)
  await page.getByTitle('Choose a day', { exact: true }).click()
  await label('Choose a date', dialog).fill('2028-02-29')
  await click('Go', dialog)
  assert.match(await selected.innerText(), /29/)
  assert.match(await selected.innerText(), /2028/)
  await click('Today')
  assert.equal(await selected.getAttribute('datetime'), '2027-01-17')
  assert.deepEqual((await store()).tasks, initial.tasks)
  await click('Add task after Lunch')
  await label('Task', dialog).fill('Review notes')
  await click('Add task', dialog)
  assert.deepEqual(
    (await store()).tasks.map((t) => t.title),
    ['Write an introduction', 'Lunch', 'Review notes', 'Dinner'],
  )
  assert.equal(initial.theme, 'dark')
  await label('Deep work hours for Write an introduction').fill('1.25')
  await saved()
  await shot('night-day')
  await page.reload()
  await click('Day plan')
  await button('Switch to light mode').waitFor()
  assert.equal(await dialog.count(), 0)
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark')
  assert.equal(await page.locator('.review-alert').count(), 0)
  console.log(
    'PASS: four-question first run, date picker and stepper including leap day, manual focus, first-run dismissal and theme persistence',
  )

  await click('Start focus')
  await time('2027-01-17T15:00:00')
  await page.locator('.review-alert').waitFor()
  assert.equal(await page.locator('.timer-face strong').innerText(), '24:00')
  await click('Pause focus')
  await time('2027-01-17T15:03:00')
  assert.equal(await page.locator('.timer-face strong').innerText(), '24:00')
  await click('Resume focus')
  await click('Open plan', page.locator('.review-alert'))
  await label('Daily Note').fill('Keep this version')
  await click('Mark planned', page.locator('.review-alert'))
  const reviewed = await store()
  assert.equal(reviewed.daySnapshots.length, 1)
  assert.equal(reviewed.daySnapshots[0].note, 'Keep this version')
  await label('Daily Note').fill('Updated after review')
  await click('Help')
  await dialog.locator('summary').filter({ hasText: 'Daily Note' }).click()
  await click('Daily journal', dialog)
  const frozenDay = dialog.locator('.day-snapshot')
  await frozenDay.locator('summary').click()
  await frozenDay.getByText('Keep this version', { exact: true }).waitFor({ state: 'visible' })
  await click('Close', dialog)
  await click('Long-term vision')
  await time('2027-01-17T15:27:01')
  await click('Day plan')
  await button('Start break').waitFor()
  assert.equal(await page.locator('.timer-face strong').innerText(), '05:00')
  assert.equal(await page.locator('.hours-total').innerText(), '1.25 h')
  await click('Start break')
  await time('2027-01-17T15:32:02')
  await button('Start focus').waitFor()
  assert.deepEqual((await store()).tasks, reviewed.tasks)
  assert.equal((await store()).daySnapshots[0].note, 'Keep this version')
  console.log(
    'PASS: timed reminder, frozen daily review, Pomodoro over tab change, pause/resume, complete focus and break without automatically crediting hours',
  )

  await click('Long-term vision')
  assert.equal(await button('New plan').count(), 0)
  assert.equal(
    await chart.locator('.today-line').evaluate((el) => getComputedStyle(el).borderLeftColor),
    'rgb(0, 0, 255)',
  )
  assert.equal(await button('New group').count(), 0)
  await click('New vision')
  await dialog.locator('input[name=goal]').fill('Personal growth')
  await click('Save and finish', dialog)
  await addInterval('Personal growth', 'Prepare a presentation', 3, 10, 80)
  await addInterval('Career', 'Send applications', 5, 11, 0)
  await click('Move group Personal growth up', chart)
  const original = await plan('vision')
  assert.deepEqual(
    original.groups.map((g) => [g.name, g.rows]),
    [
      ['Personal growth', [1]],
      ['Career', [0, 2]],
    ],
  )
  const fills = await chart
    .locator('.paint')
    .evaluateAll((els) =>
      els.map((el) => [getComputedStyle(el).backgroundColor, el.firstElementChild?.style.width]),
    )
  assert.equal(fills[0][1], '80%')
  assert.equal(fills[2][1], '0%')
  assert.ok(fills.every(([bg]) => bg !== 'rgb(255, 255, 255)' && bg !== 'rgba(0, 0, 0, 0)'))
  await click('Collapse group Career', chart)
  assert.equal(await chart.locator('.mark:visible').count(), 1)
  await click('Expand group Career', chart)
  await click('Milestone', chart)
  await label('Label (optional)', dialog).fill('Interview')
  await label('Position', dialog).selectOption('8')
  await dialog.getByRole('combobox', { name: 'Milestone color' }).selectOption('red')
  await click('Add milestone', dialog)
  await saved()
  assert.equal(
    await chart.locator('.milestone-line').evaluate((el) => getComputedStyle(el).borderLeftColor),
    'rgb(255, 0, 0)',
  )
  await chart.locator('.guide-label:not(.today-label) button').first().click()
  await dialog.getByRole('combobox', { name: 'Milestone color' }).selectOption('teal')
  await click('Save changes', dialog)
  assert.equal(
    await chart.locator('.milestone-line').evaluate((el) => getComputedStyle(el).borderLeftColor),
    'rgb(0, 128, 128)',
  )
  await saved()
  const beforeToggle = await plan('vision')
  const toggle = button('Show milestones', chart)
  assert.equal(await toggle.getAttribute('aria-pressed'), 'true')
  await toggle.click()
  assert.equal(await chart.locator('.milestone-line, .guide-label').count(), 0)
  assert.equal(await chart.locator('.today-line').count(), 1)
  assert.deepEqual(await plan('vision'), beforeToggle)
  await toggle.click()
  assert.equal(await chart.locator('.milestone-line').count(), 1)
  await shot('night-groups')
  const source = (await plan('vision')).source
  const scroll = chart.locator('.timeline-scroll')
  await scroll.hover()
  const initialWidth = await scroll.evaluate((el) => el.scrollWidth)
  await page.keyboard.down('Control')
  await page.mouse.wheel(0, -160)
  await page.keyboard.up('Control')
  await page.waitForFunction(
    (width) => document.querySelector('.chart-card .timeline-scroll').scrollWidth > width,
    initialWidth,
  )
  assert.ok((await plan('vision')).viewport.zoom > 100)
  await dragMilestone('label', 36, 2.2, 10)
  await dragMilestone('label', 36, 3, 11, 'return')
  await dragMilestone('line', 36, -2, 6, 'cancel')
  await dragMilestone('line', 36, -9, 1)
  await chart.getByRole('button', { name: /Reset zoom/ }).click()
  await addInterval('Career', 'Continue training', 10, 16, 35)
  await click('Hide first year', chart)
  await click('Hide last year', chart)
  const clipped = await plan('vision')
  await chart.locator('.mark').click()
  await label('Start', dialog).selectOption('13')
  await click('Duplicate', dialog)
  const copied = await plan('vision')
  assert.deepEqual(
    copied.groups.map((g) => g.rows),
    [[1], [0, 2, 3, 4]],
  )
  assert.deepEqual(copied.viewport, clipped.viewport)
  assert.equal(copied.source.match(/progress=35\]\{Continue training\}\{10\}\{16\}/g)?.length, 2)
  await page.keyboard.press('ControlOrMeta+z')
  assert.deepEqual(await plan('vision'), clipped)
  await click('Table', chart)
  await page.keyboard.press('Meta+Shift+z')
  assert.deepEqual(await plan('vision'), copied)
  await click('Undo chart edit', chart)
  await click('Timeline', chart)
  await page.keyboard.press('ControlOrMeta+z')
  await click('Hide first year', chart)
  await click('Hide last year', chart)
  assert.equal((await plan('vision')).source, source)
  assert.deepEqual((await plan('vision')).viewport, { start: 12, end: 36, zoom: 100 })
  await click('Save snapshot')
  await click('Save snapshot', dialog)
  const snap = page.locator('.snapshot').first()
  assert.equal(await snap.locator('.chart-caption').innerText(), 'Jan 17, 2027')
  assert.equal(await snap.locator('.mark').count(), 3)
  assert.equal(await snap.locator('.milestone-hit, .guide-label button:enabled').count(), 0)
  assert.equal((await store()).snapshots[0].source, source)
  await page.reload()
  await click('Long-term vision')
  assert.equal(await chart.locator('.mark').count(), 0)
  assert.equal(await chart.locator('.group-row').count(), 0)
  assert.equal(await chart.locator('.row-title').count(), 0)
  await click('Show all years', chart)
  assert.equal(await chart.locator('.mark').count(), 3)
  await click('Full screen', chart)
  await page.locator('.reading').waitFor()
  await shot('night-reader')
  await click('Exit full screen')
  await click('Edit group Personal growth', chart)
  await click('Remove group', dialog)
  assert.equal((await plan('vision')).groups.length, 1)
  assert.equal(await chart.locator('.mark').count(), 3)
  await click('Undo chart edit', chart)
  assert.deepEqual((await plan('vision')).groups, original.groups)
  console.log(
    'PASS: grouped timelines, folding and ordering, gray/blue progress, milestone color editing, Ctrl-wheel zoom, reversible trim and full snapshots',
  )

  await click('Monthly plan')
  assert.ok(await button('Redo chart edit', chart).isDisabled(), 'no redo from another chart')
  const before = await marker(chart)
  assert.ok(Math.abs(parseFloat(before) - 1600 / 31) < 0.01)
  assert.equal(await chart.locator('.today-label').count(), 1)
  await click('Plan reminders')
  const row = dialog.locator('.reviews > div').filter({ hasText: 'Monthly plan' })
  await click('Edit reminder', row)
  await label('Date', dialog).fill('2027-01-17')
  await click('Save changes', dialog)
  await click('Mark planned', row)
  await click('Done', dialog)
  assert.equal(await marker(snap), before)
  await time('2027-01-18T09:00:00')
  await page.waitForFunction(
    (value) => document.querySelector('.chart-card .today-line')?.style.left !== value,
    before,
  )
  assert.notEqual(await marker(chart), before)
  assert.equal(await marker(snap), before)
  await click('Plan settings', chart)
  await click('Today line', dialog)
  assert.ok(await label('Follow today automatically', dialog).isChecked())
  await click('Cancel', dialog)
  await click('Next month', chart)
  await saved()
  assert.equal(await chart.locator('.today-line').count(), 0)
  assert.equal(await chart.locator('.mark').count(), 1, 'second portion of January 17–February 16')
  await click('Previous month', chart)
  assert.equal(await chart.locator('.mark').count(), 1)
  await click('Switch to light mode')
  await saved()
  await shot('live-marker')
  console.log(
    'PASS: unchanged review captured, live marker rolled over while open, snapshot stayed fixed, monthly calendar pages preserved',
  )
  await click('Long-term vision')
  await click('Add divider', chart)
  await click('Add divider', dialog)
  await chart.locator('.divider').waitFor()
  await click('Add divider', chart)
  await click('Add divider', dialog)
  await click('Undo chart edit', chart)
  assert.ok(await button('Redo chart edit', chart).isEnabled())
  await click('LaTeX', chart)
  await click('New vision')
  await dialog.locator('input[name=entry]').fill('Learn a language')
  await click('Save and finish', dialog)
  await button('Learn a language', chart).waitFor()
  assert.equal(await dialog.count(), 0, 'reopening Setup does not repeat the theme prompt')
  assert.ok(await button('Undo chart edit', chart).isDisabled())
  assert.ok(await button('Redo chart edit', chart).isDisabled())
  await click('LaTeX', chart)
  assert.match((await plan('vision')).source, /Learn a language/)
  await click('Apply & view', chart)
  assert.equal(await chart.locator('.mark').count(), 4)
  console.log('PASS: adding to the open calendar through Setup invalidates stale undo and editor text')

  await click('Short-term projects')
  await click('New project')
  await label('Group name', dialog).fill('New project group')
  await click('Create group', dialog)
  await button('Add activity to New project group', chart).waitFor()
  await page.keyboard.press('ControlOrMeta+z')
  assert.equal(await button('Add activity to New project group', chart).count(), 0)
  await click('Add activity', chart)
  const picker = label('Group', dialog)
  assert.equal(await picker.inputValue(), '')
  assert.equal(await picker.getByRole('option', { name: 'Choose a new role' }).count(), 1)
  await picker.selectOption({ label: 'Learn a language' })
  await dialog
    .getByText('This activity from your long-term vision becomes a group here.', { exact: true })
    .waitFor()
  await label('Activity name', dialog).fill('Take a beginner class')
  await click('Amber', dialog)
  await shot('vision-as-group')
  await click('Add activity', dialog)
  await click('Add activity', chart)
  await label('Activity name', dialog).fill('Take a walk')
  await click('New group', dialog)
  await label('Group name', dialog).fill('Fitness')
  await click('Rose', dialog)
  await click('Add activity', dialog)
  const grouped = await plan('projects')
  assert.deepEqual(
    grouped.groups.map((g) => [g.name, g.color, g.rows]),
    [
      ['Choose a new role', 'violet', [0]],
      ['Learn a language', 'amber', [1]],
      ['Fitness', 'rose', [2]],
    ],
  )
  await click('Save snapshot')
  await click('Save snapshot', dialog)
  await click('Edit group Fitness', chart)
  await click('Blue', dialog)
  await click('Save group', dialog)
  await click('Move group Fitness up', chart)
  assert.equal((await plan('projects')).groups[1].color, 'blue')
  assert.deepEqual((await store()).snapshots[0].groups, grouped.groups)
  await shot('project-colors')
  await click('Add activity', chart)
  await click('New group', dialog)
  await label('Group name', dialog).fill('Never committed')
  await click('Cancel', dialog)
  assert.equal((await plan('projects')).groups.length, 3)
  await click('Monthly plan')
  await click('New task')
  assert.equal(await picker.count(), 0)
  await label('Activity name', dialog).fill('Read a chapter')
  await click('New group', dialog)
  await label('Group name', dialog).fill('Reading')
  await click('Violet', dialog)
  await click('Add activity', dialog)
  await click('New task')
  assert.equal(await picker.inputValue(), '')
  await click('New group', dialog)
  await label('Group name', dialog).fill('Language practice')
  await label('Activity name', dialog).fill('Learn a phrase')
  await click('Add activity', dialog)
  await shot('monthly-groups')
  const monthly = await plan('monthly')
  await click('Undo chart edit', chart)
  assert.equal(await chart.locator('.mark').count(), 2)
  assert.equal(await chart.locator('.group-row').count(), 1)
  await click('Table', chart)
  await click('Redo chart edit', chart)
  assert.deepEqual(await plan('monthly'), monthly)
  await click('Timeline', chart)
  assert.equal(await chart.locator('.mark').count(), 3)
  await click('Undo chart edit', chart)
  await saved()
  await page.reload()
  await click('Short-term projects')
  assert.equal((await plan('projects')).groups[1].color, 'blue')
  console.log(
    'PASS: suggested and custom project groups, color editing, optional monthly groups, cancellation, snapshots and undo',
  )

  // An older workspace can have projects and a vision, but no saved groups yet.
  const older = structuredClone(initial)
  delete older.plans[0].groups
  delete older.plans[1].groups
  await page.evaluate(
    (data) => localStorage.setItem('multi-resolution-planning.workspace', JSON.stringify(data)),
    older,
  )
  await page.reload()
  await click('Short-term projects')
  await click('Add activity', chart)
  assert.equal(await picker.locator('option:checked').innerText(), 'Choose a new role')
  await shot('first-project-group')
  await click('Cancel', dialog)
  assert.deepEqual(await plan('projects'), older.plans[1])
  await chart.locator('.mark').first().click()
  assert.equal(await picker.inputValue(), '')
  await picker.selectOption({ label: 'Choose a new role' })
  await click('Save changes', dialog)
  const restored = await plan('projects')
  assert.equal(restored.source, older.plans[1].source)
  assert.equal(restored.groups[0].color, 'blue')
  assert.deepEqual(restored.groups[0].rows, [0])
  await click('Undo chart edit', chart)
  assert.deepEqual(await plan('projects'), older.plans[1])
  assert.deepEqual(errors, [])
  console.log(
    'PASS: no groups required to choose a goal on new or existing projects; undo restores older data',
  )
} catch (err) {
  await shot('regression-failed').catch(() => {})
  console.error(errors)
  throw err
} finally {
  await app.close()
}
