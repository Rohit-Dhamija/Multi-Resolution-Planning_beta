import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const app = await chromium.launch({
  channel: process.env.MRP_BROWSER || (process.platform === 'win32' ? 'msedge' : 'chrome'),
})
const page = await app.newPage({ viewport: { width: 1366, height: 810 }, colorScheme: 'dark' })
const url = pathToFileURL(resolve('dist/index.html')).href
const key = 'multi-resolution-planning.workspace'
const store = () => page.evaluate((k) => JSON.parse(localStorage.getItem(k)), key)
const dialog = page.locator('dialog')
const btn = (name, root = page) => root.getByRole('button', { name, exact: true })
const click = (name, root) => btn(name, root).click()
const field = (name, root = page) => root.getByLabel(name, { exact: true })
const saved = () => page.getByText('Saved locally', { exact: true }).waitFor()
const shot = async (name) => {
  await page.mouse.move(2, 2)
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: `build/v3-${name}.png`, animations: 'disabled' })
}
const add = async (name, text, root = page) => {
  const f = field(name, root)
  await f.fill(text)
  await f.press('Enter')
}
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
page.on('request', (r) => {
  if (!/^(file:|data:|blob:)/.test(r.url())) errors.push(r.url())
})
page.setDefaultTimeout(7500)
mkdirSync('build', { recursive: true })
try {
  await page.clock.setFixedTime(new Date('2026-12-28T15:30:00'))
  await page.goto(url)
  await btn('Long-term Goal').waitFor()
  await shot('welcome')
  await click('Not now')
  assert.equal(await page.locator('.tabs [aria-current=page]').innerText(), 'Long-term vision')
  await click('Day plan')
  await field('Add a task').waitFor()
  await shot('first')
  assert.match(await page.locator('.day-date').innerText(), /2027.*\n.*January 1/s)
  const positions = await page
    .locator('nav.tabs > button')
    .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().top))
  assert.equal(positions.length, 4)
  assert.equal(new Set(positions).size, 1)
  // Reproduce the original pre-release January 1 stepper bug on January 17.
  await page.getByTitle('Choose a day', { exact: true }).click()
  await field('Choose a date', dialog).fill('2027-01-17')
  await click('Go', dialog)
  assert.match(await page.locator('.day-stepper time').innerText(), /17/)
  assert.match(await page.locator('.day-date h1').innerText(), /January 17/)
  await click('Previous day')
  assert.match(await page.locator('.day-stepper time').innerText(), /16/)
  await saved()
  await page.clock.setFixedTime(new Date('2027-01-01T10:30:00'))
  await page.reload()
  await click('Guided setup')
  await shot('guide')
  assert.equal(await dialog.locator('.guide-example').count(), 2)
  await dialog.getByText('Examples', { exact: true }).waitFor()
  for (const card of await dialog.locator('.guide-example').all()) {
    const action = await card.getByText('Use example', { exact: true }).boundingBox()
    const text = await card.locator('strong').boundingBox()
    assert.ok(action.x > text.x && action.y + action.height <= text.y)
  }
  assert.equal(await dialog.locator('input[name=entry]').inputValue(), '')
  assert.match(await dialog.innerText(), /job/i)
  const career = dialog.locator('.guide-example').first()
  const growth = dialog.locator('.guide-example').last()
  await growth.click()
  assert.match(await dialog.locator('input[name=entry]').inputValue(), /build a social life/i)
  assert.equal(await field('From', dialog).inputValue(), '2027-01')
  assert.equal(await field('Through', dialog).inputValue(), '2029-12')
  await shot('long-term-example')
  await career.click()
  assert.equal(await field('Through', dialog).inputValue(), '2029-12')
  assert.equal(await field('Group', dialog).inputValue(), '')
  await click('New group', dialog)
  await field('Group name', dialog).fill('Career goals')
  await click('Rose', dialog)
  await shot('vision-group')
  await click('Next', dialog)
  await career.click()
  assert.match(await dialog.locator('input[name=entry]').inputValue(), /develop.*skills/i)
  assert.equal(
    await field('Group', dialog).locator('option:checked').innerText(),
    'Find a job that fits my strengths',
  )
  assert.equal(await field('Through', dialog).inputValue(), '2027-06')
  await shot('career-project')
  await growth.click()
  await click('Next', dialog)
  assert.match(await career.innerText(), /short course/i)
  assert.match(await growth.innerText(), /attend a social event/i)
  await growth.click()
  assert.equal(await field('Through', dialog).inputValue(), '2027-01-31')
  await click('Next', dialog)
  assert.match(await career.innerText(), /first lesson/i)
  assert.match(await growth.innerText(), /sign up for an event/i)
  await click('Back', dialog)
  await click('Back', dialog)
  assert.match(await dialog.locator('input[name=entry]').inputValue(), /make one new friend/i)
  await click('Save so far', dialog)
  await click('Plan reminders')
  await dialog.getByRole('heading', { name: 'Plan reminders' }).waitFor()
  await shot('reviews')
  await click('Done', dialog)
  await saved()
  const w = await store()
  assert.equal(w.plans.length, 3)
  assert.equal(w.tasks.length, 0)
  for (const p of w.plans) assert.doesNotMatch(p.source, /2026/)
  assert.ok(w.plans[0].source.includes(']{1}{60}'))
  assert.match(w.plans[0].source, /\{Find a job that fits my strengths\}\{1\}\{36\}/)
  assert.equal(w.plans[0].groups[0].name, 'Career goals')
  assert.equal(w.plans[0].groups[0].color, 'rose')
  assert.deepEqual(w.plans[0].groups[0].rows, [0])
  assert.equal(w.plans[1].groups[0].name, 'Find a job that fits my strengths')
  assert.ok(w.plans[1].source.includes(']{1}{24}'))
  assert.match(w.plans[1].source, /\{Make one new friend\}\{1\}\{6\}/)
  console.log(
    'PASS: horizontal tabs, January 2027 release floor, two example tracks, step navigation and review handoff',
  )

  await click('Long-term vision')
  const main = page.locator('.chart-card')
  const scroll = main.locator('.timeline-scroll')
  await scroll.waitFor()
  assert.match(await main.innerText(), /2027/)
  assert.match(await main.innerText(), /2031/)
  assert.equal(
    await main.locator('.viz-root').evaluate((el) => getComputedStyle(el).backgroundColor),
    'rgb(255, 255, 255)',
  )
  assert.ok(await page.evaluate(() => document.fonts.check('500 16px "CMU Serif"')))
  await shot('vision')
  assert.ok(await scroll.evaluate((el) => el.scrollWidth === el.clientWidth), 'all five years fit')
  await click('Zoom in', main)
  await click('Next dates', main)
  assert.ok(await scroll.evaluate((el) => el.scrollLeft > 0))
  await click('Previous dates', main)
  assert.equal(await scroll.evaluate((el) => el.scrollLeft), 0)
  await main.getByRole('button', { name: /Reset zoom/ }).click()
  await click('Save snapshot')
  await click('Save snapshot', dialog)
  await saved()
  const before = (await store()).snapshots[0]
  assert.equal(await page.locator('.snapshot').count(), 1)
  await click('Extend a year', main)
  await click('Extend a year', main)
  await saved()
  assert.match(await main.innerText(), /2033/)
  assert.ok(
    await scroll.evaluate((el) => el.scrollLeft > 0 && el.scrollWidth - el.clientWidth - el.scrollLeft < 2),
  )
  await click('New vision')
  await field('Activity name', dialog).fill('Prepare a presentation')
  await click('Choose a later month', dialog)
  await field('Start', dialog).fill('2034-01')
  await field('End', dialog).fill('2034-05')
  await click('Add activity', dialog)
  await saved()
  const after = await store()
  assert.deepEqual(after.snapshots[0], before)
  assert.match(after.plans[0].source, /\{85\}\{89\}/)
  await click('Full screen')
  await page.locator('.chart-expanded.reading').waitFor()
  await shot('fullscreen')
  // The header must stay opaque above the sticky label column, even when panned to the last month.
  assert.ok(
    await main.locator('.chart-head .chart-label').evaluate((el) => {
      const r = el.getBoundingClientRect()
      return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === el
    }),
  )
  assert.ok(
    await page.locator('.snapshot .today-label button').evaluate((el) => {
      const range = document.createRange()
      range.selectNodeContents(el)
      return range.getClientRects().length === 1
    }),
    'TODAY should fit on one line at the left edge',
  )
  assert.equal(await main.locator('.toolbar').isVisible(), false)
  await click('Show tools')
  await click('Add activity', main)
  await click('Cancel', dialog)
  await click('Read plans')
  assert.ok(await page.locator('.snapshot').isVisible())
  await page.keyboard.press('Escape')
  await page.locator('.chart-expanded').waitFor({ state: 'detached' })
  await main.locator('.timeline-scroll').focus()
  await page.keyboard.press('Home')
  assert.equal(await scroll.evaluate((el) => el.scrollLeft), 0)
  await page.keyboard.press('End')
  assert.ok(await scroll.evaluate((el) => el.scrollLeft > 0))
  const beforeWheel = await page.locator('main').evaluate((el) => el.scrollTop)
  await main.locator('.timeline-scroll').hover()
  await page.mouse.wheel(0, 500)
  await page.waitForFunction((y) => document.querySelector('main').scrollTop > y, beforeWheel)
  await shot('continuous-history')
  assert.equal(await page.locator('.chart-card .mark').count(), 2)
  assert.equal(await page.locator('.snapshot .mark').count(), 1)
  console.log(
    'PASS: white chart, horizontal pan, extend twice through 2033, automatic extension through May 2034, full screen, continuous wheel scroll with frozen snapshot',
  )

  await click('Day plan')
  await click('Heading')
  await field('Section name').fill('Morning')
  await click('Add heading', dialog)
  await add('Add a task', 'Prepare for interview')
  await click('Turn Prepare for interview into a toggle')
  const outline = page.locator('.plan-card')
  await add('Add subtask', 'Practice aloud', outline)
  await click('Add subtask to Practice aloud')
  await add('Add subtask', 'Record introduction', outline.locator('.task-details .task-details'))
  await add('Add subtask', 'Pick example', outline.locator('.task-details .task-details'))
  await field('Pick example').check()
  await field('Deep work hours for Pick example').fill('0.25')
  await field('Deep work hours for Record introduction').fill('0.5')
  await field('Deep work hours for Prepare for interview').fill('1')
  assert.equal((await page.locator('.hours-total').innerText()).trim(), '1.75 h')
  await click('Collapse Practice aloud')
  assert.equal(await field('Record introduction').count(), 0)
  await click('Expand Practice aloud')
  await add('Add a task', 'Submit application')
  await field('Submit application').check()
  await add('Add to Important & urgent', 'Call back')
  await add('Add to Important, not urgent', 'Mentoring session')
  await field('Daily Note').fill('Stay on the first day')
  await saved()
  await shot('outline')
  const original = (await store()).tasks.filter((t) => t.place === '2027-01-01')
  await click('Next day')
  await add('Add a task', 'Pre-existing meeting')
  await click('Previous day')
  const draft = field('Add to Neither urgent nor important')
  await draft.fill('Not yet submitted')
  await click('Plan tomorrow')
  await saved()
  assert.equal(await draft.inputValue(), 'Not yet submitted')
  assert.equal(
    (await store()).tasks.some((t) => t.title === 'Not yet submitted'),
    false,
  )
  await draft.press('Escape')
  assert.ok(await field('Pre-existing meeting').isVisible())
  assert.ok(await field('Record introduction').isVisible())
  assert.ok(await field('Mentoring session').isVisible())
  assert.equal(await field('Submit application').count(), 0)
  assert.equal(await field('Pick example').count(), 0)
  assert.equal(await field('Daily Note').inputValue(), '')
  assert.equal(await field('Deep work hours for Record introduction').inputValue(), '')
  assert.deepEqual(
    (await store()).tasks.filter((t) => t.place === '2027-01-01'),
    original,
  )
  await page.locator('.both .grip').first().dragTo(outline.locator('.section-title'))
  await saved()
  assert.equal(await outline.getByText('Call back', { exact: true }).count(), 1)
  await click('Previous day')
  await page.keyboard.press('Control+d')
  await saved()
  assert.equal(await field('Prepare for interview').count(), 1)
  assert.equal(await field('Record introduction').count(), 1)
  await shot('tomorrow')
  await page.reload()
  await click('Day plan')
  await field('Submit application').waitFor()
  assert.equal(await page.locator('.hours-total').innerText(), '1.75 h')
  await click('Help')
  await dialog.locator('summary').filter({ hasText: 'Daily Note' }).click()
  await click('Daily journal', dialog)
  await inputSearch('Record introduction')
  async function inputSearch(term) {
    await field('Search journal').fill(term)
    assert.equal(await dialog.locator('.journal-list button').count(), 2)
  }
  await click('Close', dialog)
  await click('Next day')
  assert.ok(await outline.getByText('Call back', { exact: true }).isVisible())
  assert.deepEqual(errors, [])
  console.log(
    'PASS: nested toggle hierarchy, actual time sum and journal search, carry forward with unrelated work preserved, shared matrix drag, Ctrl+D deduplication, restart',
  )
} catch (e) {
  console.error(e, errors)
  await shot('failure').catch(() => {})
  throw e
} finally {
  await app.close()
}
