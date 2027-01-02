import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright-core'

const browser = await chromium.launch({
  channel: process.env.MRP_BROWSER || (process.platform === 'win32' ? 'msedge' : 'chrome'),
})
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
page.setDefaultTimeout(8000)
const errors = []
page.on('pageerror', (err) => errors.push(err.message))
page.on('request', (request) => {
  if (!/^(file|blob|data):/.test(request.url())) errors.push(request.url())
})
const dialog = page.locator('dialog')
const chart = page.locator('.chart-card')
const tour = page.locator('.planner-tour')
const button = (name, root = page) => root.getByRole('button', { name, exact: true })
const click = (name, root) => button(name, root).click()
const field = (name, root = page) => root.getByLabel(name, { exact: true })
const style = (el, prop) => el.evaluate((node, key) => getComputedStyle(node)[key], prop)
const store = async () => {
  await page.locator('button.local').getByText('Saved locally', { exact: true }).waitFor()
  return page.evaluate(() => JSON.parse(localStorage.getItem('multi-resolution-planning.workspace')))
}
const clock = async (time) => {
  await page.clock.setFixedTime(new Date(`2027-01-17T${time}:00`))
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
}
const shot = async (name) => {
  await page.mouse.move(1, 1)
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: `build/v4/${name}.png`, animations: 'disabled' })
}
const addOtherHours = async (hours) => {
  await page.locator('.focus-log').click()
  await field('Other deep work hours', dialog).fill(hours)
  await click('Done', dialog)
}
async function guidedGroups() {
  const key = 'multi-resolution-planning.workspace'
  const preview = page.locator('.plan-examples')
  const entry = dialog.locator('input[name=entry]')
  const goalName = 'Explore the islands and document the plants of the entire archipelago'
  const fresh = async () => {
    await store() // Flush the outgoing profile before clearing this isolated test origin.
    await page.evaluate(() => localStorage.clear())
    await page.reload()
    await button('Long-term Goal', dialog).waitFor()
  }
  const toggleInHelp = async (action, next) => {
    await dialog.getByRole('button', { name: action }).click()
    assert.ok(await dialog.isVisible())
    assert.ok(
      await dialog.getByRole('button', { name: next }).evaluate((el) => el === document.activeElement),
    )
  }
  await page.setViewportSize({ width: 1280, height: 720 })
  await fresh()
  await click('Restore backup', dialog)
  await dialog.getByRole('heading', { name: 'Backup & restore' }).waitFor()
  await click('Done', dialog)
  assert.equal(await preview.count(), 1, 'canceling a restore is not a workspace change')
  await fresh()
  await store()
  await page.reload()
  await click('Not now', dialog)
  await preview.waitFor()
  assert.ok(
    await preview
      .locator('.group-toggle')
      .first()
      .evaluate((el) => el.getBoundingClientRect().bottom < innerHeight),
  )
  const skipped = await store()
  await page.reload()
  await preview.waitFor()
  await click('Help')
  await toggleInHelp('Hide Example Goals', 'See Example Goals')
  await click('Done', dialog)
  assert.equal(await preview.count(), 0)
  await page.reload()
  await click('Day plan')
  await click('Help')
  await toggleInHelp('See Example Goals', 'Hide Example Goals')
  await page.keyboard.press('Escape')
  assert.ok(await page.locator('.plan-card').isVisible())
  assert.equal(await preview.count(), 0)
  await click('Long-term vision')
  await preview.waitFor()
  await page.reload()
  await preview.waitFor()
  assert.deepEqual(await store(), skipped)
  // A pre-update, deliberately empty profile has no visibility preference.
  await page.evaluate(
    ([k, w]) => {
      localStorage.clear()
      localStorage.setItem(k, JSON.stringify(w))
    },
    [key, skipped],
  )
  await page.reload()
  await chart.waitFor()
  assert.equal(await preview.count(), 0)
  await click('Help')
  await toggleInHelp('See Example Goals', 'Hide Example Goals')
  await toggleInHelp('Hide Example Goals', 'See Example Goals')
  await click('Done', dialog)
  assert.deepEqual(await store(), skipped)
  await fresh()
  await click('Long-term Goal', dialog)
  for (let i = 0; i < 3; i++) await click('Next', dialog)
  await click('See my plan', dialog)
  await click('Skip tour')
  await preview.waitFor()
  await store()
  await page.reload()
  await preview.waitFor()
  await page.setViewportSize({ width: 1280, height: 780 })
  await fresh()
  await click('Long-term Goal', dialog)
  await dialog.locator('input[name=goal]').fill(goalName)
  await entry.fill('Map local beaches')
  await click('Rose', dialog)
  await click('Next', dialog)
  await entry.fill('Walk the coast')
  assert.equal(await dialog.locator('.group-selection option:checked').innerText(), 'Map local beaches')
  await dialog.getByText('This objective becomes a project group.', { exact: true }).waitFor()
  await click('Next', dialog)
  await entry.fill('Check the tides')
  const select = dialog.locator('.group-selection select')
  assert.equal(await select.inputValue(), '')
  await select.selectOption({ label: 'Walk the coast' })
  await dialog
    .getByText('This activity from your short-term projects becomes a group here.', { exact: true })
    .waitFor()
  await click('Back', dialog)
  await entry.fill('Walk the shore')
  await click('Next', dialog)
  assert.equal(await select.locator('option:checked').innerText(), 'Walk the shore')
  await click('Save and finish', dialog)
  await tour.waitFor()
  await store()
  const heading = await preview.locator('h2').boundingBox()
  const intro = await tour.boundingBox()
  assert.ok(heading.y >= intro.y + intro.height, 'the tour should leave the preview heading visible')
  await click('Skip tour')
  await click('Keep light mode')
  const user = await store()
  assert.equal(user.version, 4)
  assert.deepEqual(
    user.plans.map((p) => p.groups.map((g) => [g.name, g.color, g.rows])),
    [goalName, 'Map local beaches', 'Walk the shore', 'Walk the shore'].map((name) => [[name, 'rose', [0]]]),
  )
  assert.ok(!user.plans[0].source.includes(goalName))
  assert.doesNotMatch(JSON.stringify(user), /Your Favorite Sport|Get a Job|First match/)
  const toggle = chart.locator('.group-toggle')
  assert.equal(await toggle.textContent(), goalName)
  const title = toggle.locator('span')
  assert.equal(await style(title, 'whiteSpace'), 'nowrap')
  assert.ok(await title.evaluate((el) => el.scrollWidth > el.clientWidth))
  await toggle.focus()
  assert.equal(await chart.getByRole('tooltip').textContent(), goalName)
  await page.keyboard.press('Escape')
  await click('Switch to dark charts')
  for (const [tab, first, second] of [
    ['Long-term vision', 'Example Goal (Your Favorite Sport)', 'Example Goal (Get a Job)'],
    ['Short-term projects', 'Improve technique', 'Skill development'],
    ['Monthly plan', 'Practise the fundamentals', 'Build a portfolio'],
  ]) {
    await click(tab, page.locator('.tabs'))
    assert.deepEqual(await preview.locator('.group-toggle').allTextContents(), [first, second])
    assert.equal(await preview.locator('.mark').count(), 6)
    assert.equal(await preview.locator('.milestone-line').count(), tab === 'Short-term projects' ? 1 : 0)
    assert.equal(await preview.locator('.milestone-hit, .guide-label button:enabled').count(), 0)
    await preview.screenshot({ path: `build/v4/example-${tab.split(' ')[0]}.png` })
  }
  await click('Table', chart)
  assert.equal(await preview.locator('th[scope=rowgroup]').count(), 2)
  await page.emulateMedia({ media: 'print' })
  assert.equal(await preview.isVisible(), false)
  await page.emulateMedia({ media: 'screen' })
  await click('Timeline', chart)
  const before = await store()
  await click('Hide Example Goals', preview)
  assert.ok(await page.locator('.page-heading').evaluate((el) => el === document.activeElement))
  await click('Long-term vision')
  assert.equal(await preview.count(), 0)
  assert.deepEqual(await store(), before)
  const custom = async () => {
    await click(`Edit group ${goalName}`, chart)
    assert.equal(await dialog.locator('.group-colors button').count(), 5)
    // Exercise the native input's change event without driving an OS color dialog.
    await dialog.locator('input[type=color]').evaluate((el) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, '#49a2bc')
      el.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await dialog.getByText(/Version 1.0.0 won’t open/).waitFor()
  }
  await custom()
  await click('Cancel', dialog)
  assert.deepEqual(await store(), before)
  await custom()
  await click('Save group', dialog)
  const after = await store()
  assert.equal(after.version, 5)
  assert.equal(after.plans[0].groups[0].color, '#49a2bc')
  assert.equal(after.plans[1].groups[0].color, 'rose')
  assert.deepEqual(
    await page.evaluate((k) => JSON.parse(localStorage.getItem(k + '.before-upgrade.5')), key),
    before,
  )
  await page.reload()
  await chart.locator('.group-toggle').waitFor()
  assert.equal(await preview.count(), 0)
  assert.equal(
    await chart.locator('.group-row').evaluate((el) => el.style.getPropertyValue('--group-accent')),
    '#49a2bc',
  )
  await click('New vision')
  await dialog.locator('input[name=goal]').fill('Second goal')
  await click('Save and finish', dialog)
  const reopened = await store()
  assert.equal(reopened.plans[0].groups[1].name, 'Second goal')
  assert.deepEqual(reopened.plans[0].groups[1].rows, [])
  assert.equal(await preview.count(), 0)
  await click('Add divider', chart)
  await click('Add divider', dialog)
  const withDivider = await store()
  await click('Help')
  await toggleInHelp('See Example Goals', 'Hide Example Goals')
  await click('Done', dialog)
  await preview.waitFor()
  assert.deepEqual(await store(), withDivider)
  await click('Undo chart edit', chart)
  assert.deepEqual(await store(), reopened)
  assert.equal(await preview.count(), 1)
  console.log(
    'PASS: independent example visibility, Help toggles, inherited groups, single-line labels, portable color upgrade and restart',
  )
}
async function windowsSetup() {
  // Browser-only stand-in: neither a login setting nor a real desktop profile is touched.
  await page.addInitScript(() => {
    window.startupCalls = []
    window.readback = sessionStorage.getItem('startup') ?? 'off'
    window.plannerDesktop = {
      load: () => ({ path: 'test', data: sessionStorage.getItem('workspace') }),
      save(json) {
        sessionStorage.setItem('workspace', json)
        return null
      },
      windowsStartup(...args) {
        window.startupCalls.push(args)
        if (args.length) window.readback = window.writeResult ?? (args[0] ? 'on' : 'off')
        return window.readback
      },
    }
  })
  const calls = () => page.evaluate(() => window.startupCalls)
  const topic = page.getByText('Windows startup & pinning', { exact: true })
  const toggle = field('Open when I sign in to Windows')
  const intro = page.locator('.planner-intro')
  await page.reload()
  await click('Long-term Goal', dialog)
  for (let i = 0; i < 3; i++) await click('Next', dialog)
  await click('See my plan', dialog)
  await click('Keep light mode')
  assert.equal(await topic.count(), 0, 'do not compete with the tour')
  await click('Skip tour')
  await topic.waitFor()
  assert.equal(await dialog.count(), 0)
  assert.equal(await intro.locator(':focus').count(), 0)
  assert.ok(await toggle.isHidden())
  assert.deepEqual(await calls(), [[]])
  const workspace = () => page.evaluate(() => sessionStorage.getItem('workspace'))
  await page.locator('button.local').getByText('Saved locally').waitFor()
  const before = await workspace()
  await topic.press('Enter')
  await intro.getByText('Pin to taskbar').waitFor()
  await page.waitForFunction(() => window.startupCalls.length === 2)
  assert.equal(await toggle.isChecked(), false)
  await toggle.check()
  await intro.getByText('On', { exact: true }).waitFor()
  await toggle.uncheck()
  assert.deepEqual(await calls(), [[], [], [true], [false]])
  await page.evaluate(() => (window.writeResult = 'disabled'))
  await toggle.click()
  await intro.getByText(/Disabled by Windows/).waitFor()
  assert.ok(await toggle.isDisabled())
  assert.equal(await toggle.isChecked(), false, 'a blocked change must not be shown as enabled')
  await click('Dismiss Windows startup & pinning')
  assert.equal(await intro.count(), 0)
  await click('Help')
  await dialog.getByRole('button', { name: /^Take the tour/ }).click()
  await click('Skip tour')
  assert.equal(await intro.count(), 0)

  await page.locator('button.local').getByText('Saved locally').waitFor()
  assert.equal(await workspace(), before, 'Windows startup is not workspace data')
  await page.reload()
  await click('Help')
  assert.equal(await intro.count(), 0, 'returning users only see the setting in Help')
  for (const [state, text] of [
    ['disabled', 'Disabled by Windows'],
    ['error', 'Couldn’t confirm'],
    ['on', /^On$/],
  ]) {
    await page.evaluate((value) => (window.readback = value), state)
    await topic.click()
    await dialog.locator('[role=status]').filter({ hasText: text }).waitFor()
    assert.equal(await toggle.isDisabled(), state !== 'on')
    assert.equal(await toggle.isChecked(), state === 'on')
    await topic.click()
  }
  assert.deepEqual(await calls(), [[], [], [], []])
  await click('Done', dialog)
  await page.evaluate(() => sessionStorage.removeItem('workspace'))
  await page.reload()
  await click('Not now')
  assert.equal(await topic.count(), 0, 'do not compete with the theme')
  await click('Keep light mode')
  await topic.waitFor()
  await page.evaluate(() => sessionStorage.setItem('startup', 'unavailable'))
  await page.reload()
  await click('Help')
  assert.equal(await topic.count(), 0)
  console.log('PASS: Windows invitation, Help, explicit startup choices and OS readback via mock bridge')
}
const selected = () => page.locator('.day-stepper time').getAttribute('datetime')
const row = (day) => page.locator(`.recent-day[data-date="${day}"]`)
const note = field('Daily Note')
const color = field('Daily Note color')
const goal = 'Build a social life'
const task = 'Sign up for an event'
mkdirSync('build/v4', { recursive: true })
try {
  await clock('14:30')
  await page.goto(pathToFileURL(resolve('dist/index.html')).href)
  assert.equal(await page.title(), 'Multi-Resolution Planning')
  assert.equal(
    await dialog.locator('.guide-welcome p').textContent(),
    'Start with one goal. Build your plan in four steps, from long-term vision to a daily task.',
  )
  await click('Long-term Goal', dialog)
  assert.equal(await dialog.locator('.guide-nav button').count(), 4)
  for (const [i, end] of ['2029-12', '2027-06', '2027-02-16', null].entries()) {
    assert.equal(await dialog.locator('header .eyebrow').textContent(), `Step ${i + 1} of 4`)
    const entry = dialog.locator('input[name=entry]')
    assert.equal(await entry.inputValue(), '')
    await dialog.locator('.guide-example').last().click()
    if (end) assert.equal(await field('Through', dialog).inputValue(), end)
    else assert.equal(await field('Date', dialog).inputValue(), '2027-01-17')
    if (i === 1) await click('Rose', dialog)
    if (i === 2) assert.match(await dialog.innerText(), /One bar on each calendar/)
    await shot(`question-${i + 1}`)
    await click(end ? 'Next' : 'See my plan', dialog)
  }
  const initial = await store()
  assert.equal(initial.version, 4)
  assert.equal(initial.theme, 'light')
  assert.ok(await button('Try dark mode').isVisible())
  assert.equal(await dialog.count(), 0, 'the theme offer must not block the first chart')
  assert.equal(initial.plans[1].groups[0].name, goal)
  assert.equal(initial.plans[1].groups[0].color, 'rose')
  assert.deepEqual(
    initial.reviews.map((r) => r.repetition.cadence),
    ['quarterly', 'monthly', 'twiceMonthly', 'daily'],
  )
  assert.ok(initial.reviews.every((r) => r.time === '15:00'))
  assert.equal(await page.locator('.tabs button').count(), 4)
  for (const [step, next, action, years] of [
    ['vision', 'Short-term projects', 'New vision', 3],
    ['projects', 'Monthly plan', 'New project', 1],
    ['monthly', 'Day plan', 'New task', 0],
  ]) {
    await page.locator(`[data-tour=${step}]`).waitFor()
    assert.equal(await dialog.count(), 0)
    assert.equal(await page.locator('.tabs [aria-current]').getAttribute('data-page'), step)
    assert.ok(await button(action, page.locator('.page-heading')).isVisible())
    assert.equal(await chart.locator('.mark').count(), 1)
    assert.ok(await button('Add divider', chart).isVisible())
    assert.equal(await button('New group', page.locator('.page-heading')).count(), step === 'monthly' ? 1 : 0)
    if (years) {
      assert.equal(await chart.locator('.slots:visible').count(), 2)
      assert.equal(await chart.locator('.today-label').count(), 0)
      assert.equal(await chart.locator('.slots').first().locator('span').count(), years)
      assert.ok(await chart.locator('.timeline-scroll').evaluate((el) => el.scrollWidth === el.clientWidth))
    }
    await shot(step)
    await click(next, page.locator('.tabs'))
  }
  await field(task).waitFor()
  const plan = page.locator('.plan-card')
  const matrix = page.locator('.matrix')
  assert.ok((await matrix.boundingBox()).x < (await plan.boundingBox()).x)
  assert.equal(await style(matrix.locator('.neither'), 'backgroundColor'), 'rgb(244, 245, 245)')
  assert.equal(await button('Daily journal').count(), 0)
  assert.equal(await button('Last 30 days').getAttribute('aria-expanded'), 'false')
  assert.equal(await plan.locator('.meal-slot').count(), 3)
  assert.ok(await button('Expand Eisenhower matrix').isVisible())
  assert.equal(
    await plan
      .locator('.meal-slot')
      .allTextContents()
      .then((a) => a.join('').trim()),
    '',
  )
  assert.equal(await plan.locator('.quick').count(), 0)
  assert.ok(await page.locator('.recent-days .focus-history-link').isVisible())
  assert.ok(await page.locator('.reflection .focus-log').isVisible())
  await shot('day-tour')
  await click('Try the matrix', tour)
  const input = field('Add to Important & urgent')
  await page.waitForFunction(() => document.activeElement?.matches('.both .quick input'))
  await shot('matrix')
  await input.fill('Invite a neighbor')
  await input.press('Enter')
  await page.locator('[data-tour=carry]').waitFor()
  await matrix.getByRole('checkbox', { name: 'Invite a neighbor', exact: true }).waitFor()
  await button('Add subtask to Invite a neighbor', matrix).waitFor()
  await page.locator('button.local').click()
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'detached' })
  assert.equal(await tour.getAttribute('data-tour'), 'carry')
  assert.equal(await style(button('Plan tomorrow'), 'outlineStyle'), 'solid')
  await shot('carry')
  await click('Finish tour', tour)
  await button('Expand Eisenhower matrix').waitFor()
  assert.equal(await dialog.count(), 0)
  assert.equal(await page.locator('.planner-intro').count(), 0)
  await click('Switch to dark mode')
  const built = await store()
  assert.equal(built.theme, 'dark')
  assert.equal(built.tasks.length, initial.tasks.length + 1)
  assert.equal(built.tasks.find((t) => t.title === 'Invite a neighbor').place, 'both')
  assert.deepEqual(
    built.tasks.filter((t) => t.place !== 'both'),
    initial.tasks,
  )
  assert.equal(await style(matrix.locator('.neither'), 'backgroundColor'), 'rgb(41, 43, 45)')
  await click('Help')
  assert.equal(await dialog.getByText('Windows startup & pinning').count(), 0)
  await shot('help')
  await dialog.getByRole('button', { name: /^Take the tour/ }).click()
  for (const label of ['Open Short-term projects', 'Open Monthly plan', 'Open Day plan', 'Try the matrix'])
    await click(label, tour)
  await page.keyboard.press('Escape')
  await tour.waitFor({ state: 'detached' })
  assert.equal(await dialog.count(), 0)
  assert.deepEqual(await store(), built)
  console.log(
    'PASS: four real tabs, social setup, defaults, interactive matrix, no implicit rollover or replay edits',
  )

  await click('Deep work history')
  await dialog.getByText('No hours recorded yet').waitFor()
  await shot('empty-plot')
  await click('Close', dialog)
  assert.equal(await note.getAttribute('placeholder'), 'Summarize your day in one or two words')
  await note.fill('Good company')
  assert.equal(await color.inputValue(), 'red')
  await color.selectOption('violet')
  const violet = await style(note, 'color')
  assert.equal(violet, 'rgb(217, 181, 255)')
  await field(`Deep work hours for ${task}`).fill('0.1')
  await addOtherHours('0.2')
  await click('Previous day')
  await note.fill('Quiet afternoon')
  await click('Previous day')
  await addOtherHours('0')
  await click('Previous day')
  await addOtherHours('1.5')
  await click('Today')
  assert.equal(await selected(), '2027-01-17')
  const beforeList = await store()
  await click('Last 30 days')
  const dates = page.locator('.recent-day')
  assert.equal(await dates.count(), 30)
  assert.equal(await dates.first().getAttribute('data-date'), '2027-01-17')
  assert.equal(await dates.last().getAttribute('data-date'), '2026-12-19')
  assert.equal(await style(dates.first().locator('.note-ink'), 'color'), violet)
  assert.doesNotMatch(
    await page.locator('.recent-days').innerText(),
    /Sign up for an event|Lunch|Dinner|0\.3 h/,
  )
  await page.locator('.recent-days').scrollIntoViewIfNeeded()
  await shot('recent')
  await row('2026-12-31')
    .getByRole('button', { name: /^Jump to/ })
    .click()
  assert.equal(await selected(), '2026-12-31')
  assert.equal(await dates.first().getAttribute('data-date'), '2026-12-31')
  assert.equal(await dates.last().getAttribute('data-date'), '2026-12-02')
  assert.deepEqual(await store(), beforeList, 'browsing never creates plans or records')
  await note.fill('A longer note from an earlier calendar year')
  await click('Today')
  await click('Last 30 days')
  await clock('15:00')
  await page.locator('.review-alert.is-floating').waitFor()
  assert.equal(await page.locator('.review-alert [role=status]').innerText(), 'Plan tomorrow')
  assert.doesNotMatch(await page.locator('.review-alert').innerText(), /review|snapshot|15:00|2027/i)
  await shot('arrival')
  await page.locator('.review-alert:not(.is-floating)').waitFor()
  await shot('settled')
  assert.equal((await store()).daySnapshots.length, 0)
  await click('Mark planned', page.locator('.review-alert'))
  assert.equal((await store()).daySnapshots[0].noteColor, 'violet')
  await click('Help')
  await dialog.locator('summary').filter({ hasText: 'Daily Note' }).click()
  await click('Daily journal', dialog)
  await field('Search journal').fill('Good company')
  assert.equal(await dialog.locator('.journal-day').count(), 1)
  await dialog.locator('.day-snapshot summary').click()
  assert.equal(await style(dialog.locator('.day-snapshot .note-ink'), 'color'), violet)
  await click('Close', dialog)
  await click('Deep work history')
  const points = dialog.locator('.focus-point')
  assert.deepEqual(await points.evaluateAll((nodes) => nodes.map((n) => n.dataset.date)), [
    '2027-01-14',
    '2027-01-15',
    '2027-01-17',
  ])
  assert.equal(await dialog.locator('.focus-series line').count(), 1)
  assert.equal(await dialog.locator('.focus-readout strong').innerText(), '0.3 h')
  await shot('plot')
  await click('Previous month', dialog)
  assert.equal(await field('History month', dialog).inputValue(), '2026-12')
  assert.equal(await points.count(), 0)
  await click('Next month', dialog)
  await points.first().focus()
  await page.keyboard.press('ArrowRight')
  assert.equal(await dialog.locator('.focus-readout strong').innerText(), '0 h')
  await dialog.locator('.focus-data summary').click()
  assert.equal(await style(dialog.locator('.focus-data [data-date="2027-01-17"] .note-ink'), 'color'), violet)
  await click('Open day', dialog)
  assert.equal(await selected(), '2027-01-15')
  console.log(
    'PASS: rolling 30 dates, jumps, colored notes, review arrival and grouped snapshot, exact manual hours, zero and gaps',
  )

  await click('Long-term vision')
  const hints = chart.locator('.timeline-hint')
  assert.doesNotMatch(await hints.innerText(), /Shift/)
  await click('Zoom in', chart)
  await hints.getByText('Shift', { exact: true }).waitFor()
  assert.match(await hints.innerText(), /left or right/)
  await chart.getByRole('button', { name: /Reset zoom/ }).click()
  await hints.getByText('Shift', { exact: true }).waitFor({ state: 'hidden' })
  await click('Add divider', chart)
  await click('Add divider', dialog)
  await click('Add activity', chart)
  assert.equal(await field('Group', dialog).inputValue(), '')
  assert.equal(await field('Start', dialog).inputValue(), '1')
  assert.equal(await field('End', dialog).inputValue(), '12')
  await field('Start', dialog).selectOption('4')
  assert.equal(await field('End', dialog).inputValue(), '15')
  await field('End', dialog).selectOption('11')
  await field('Start', dialog).selectOption('2')
  assert.equal(await field('End', dialog).inputValue(), '11')
  await field('Activity name', dialog).fill('Grow a garden')
  await click('Add activity', dialog)
  const band = chart.locator('.divider .band')
  const dividerGeometry = async (line) => {
    const { top, height, bandTop, bandHeight } = await line.evaluate((el) => {
      const cell = el.closest('.track').getBoundingClientRect()
      const band = el.getBoundingClientRect()
      return { top: cell.top, height: cell.height, bandTop: band.top, bandHeight: band.height }
    })
    assert.ok(height > 0 && Math.abs(bandHeight - height / 2) < 0.5)
    assert.ok(Math.abs(bandTop + bandHeight / 2 - (top + height / 2)) < 0.5)
  }
  await dividerGeometry(band)
  await click('Table', chart)
  const divider = chart.getByRole('row').filter({ hasText: 'Divider' })
  assert.deepEqual((await divider.locator('td').allTextContents()).slice(1, 5), ['Divider', '—', '—', '—'])
  const slateSource = (await store()).plans[0].source
  await click('Edit divider', divider)
  await dialog.getByRole('combobox', { name: 'Divider color' }).selectOption('teal')
  await click('Save changes', dialog)
  assert.match((await store()).plans[0].source, /fill=teal/)
  await page.keyboard.press('ControlOrMeta+z')
  assert.equal((await store()).plans[0].source, slateSource)
  await click('Delete divider', divider)
  await click('Delete', dialog)
  assert.equal(await divider.count(), 0)
  await click('Undo chart edit', chart)
  await click('Timeline', chart)
  assert.equal(await chart.locator('.mark').count(), 2)
  assert.equal(await band.count(), 1)
  await click('Save snapshot')
  await click('Save snapshot', dialog)
  const beforePaper = await store()
  const background = (root) => style(root.locator('.viz-root'), 'backgroundColor')
  const snap = page.locator('.snapshot').first()
  assert.equal(await background(chart), 'rgb(255, 255, 255)')
  await click('Switch to dark charts')
  assert.equal(await background(chart), 'rgb(24, 24, 24)')
  assert.equal(await background(snap), 'rgb(24, 24, 24)')
  await dividerGeometry(band)
  await dividerGeometry(snap.locator('.divider .band'))
  assert.equal(await style(chart.locator('.row-title').first(), 'color'), 'rgb(255, 255, 255)')
  await shot('dark-paper')
  await click('Switch to light mode')
  assert.equal(await background(chart), 'rgb(24, 24, 24)')
  assert.deepEqual(await store(), { ...beforePaper, theme: 'light', chartTheme: 'dark' })
  await page.reload()
  await click('Full screen')
  await page.locator('.reading').waitFor()
  assert.equal(await background(snap), 'rgb(24, 24, 24)')
  await click('Switch to light charts')
  assert.equal(await background(chart), 'rgb(255, 255, 255)')
  await click('Exit full screen')
  await click('Plan reminders')
  const repeat = dialog.getByRole('combobox', { name: 'Repeat' })
  assert.equal(await repeat.inputValue(), 'quarterly')
  for (const [key, cadence] of [
    ['projects', 'monthly'],
    ['monthly', 'twiceMonthly'],
    ['daily', 'daily'],
  ]) {
    await dialog.getByRole('combobox', { name: 'Plan', exact: true }).selectOption(key)
    assert.equal(await repeat.inputValue(), cadence)
  }
  await click('Done', dialog)
  await click('Day plan')
  assert.equal(await note.inputValue(), 'Good company')
  assert.equal(await style(note, 'color'), 'rgb(114, 65, 157)')
  for (const [width, height] of [
    [860, 610],
    [390, 844],
  ]) {
    await page.setViewportSize({ width, height })
    assert.ok(await page.locator('main').evaluate((el) => el.scrollWidth <= el.clientWidth))
    if (width === 390) assert.ok((await plan.boundingBox()).y < (await matrix.boundingBox()).y)
    await click('Help')
    await click('Done', dialog)
    await click('Deep work history')
    await shot(`plot-${width}`)
    await click('Close', dialog)
    await page.locator('button.local').click()
    await dialog.getByRole('heading', { name: 'Backup & restore' }).waitFor()
    await shot(`backups-${width}`)
    await click('Done', dialog)
  }
  console.log(
    'PASS: independently saved chart paper, centered half-height divider, snapshots, layer-aware reminders and narrow layouts',
  )
  await clock('12:00')
  await guidedGroups()
  await windowsSetup()
  assert.deepEqual(errors, [])
} catch (err) {
  await shot('failure').catch(() => {})
  console.error(errors)
  throw err
} finally {
  await browser.close()
}
