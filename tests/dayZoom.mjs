import assert from 'node:assert/strict'

export async function dayZoom(browser, url, key) {
  const page = await browser.newPage({ viewport: { width: 1840, height: 1020 } })
  page.setDefaultTimeout(6000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const btn = (name) => page.getByRole('button', { name, exact: true })
  const card = page.locator('.plan-card')
  const scale = () => card.evaluate((el) => Number(getComputedStyle(el).zoom))
  const raw = () => page.evaluate((k) => localStorage.getItem(k), key)
  const reset = () => page.keyboard.press('ControlOrMeta+0')
  const zoom = (deltaY) => card.dispatchEvent('wheel', { ctrlKey: true, deltaY })
  const date = '2027-01-02'
  let id = 0
  function task(title, extra = {}) {
    return { id: `row-${++id}`, kind: 'task', title, done: false, steps: [], note: '', ...extra }
  }
  const long = 'Label the containers and bring the instructions for setting up the garden beds'
  let branch = task(long, { hours: '1.25' })
  for (let i = 1; i <= 6; i++) branch = task(`Group ${i}`, { steps: [branch] })
  const tasks = [
    { ...branch, place: date },
    { ...task('Gather supplies', { parallel: true }), place: date },
    { ...task('Arrange transport', { steps: [task('Check the timetable')] }), place: 'urgent' },
  ]
  try {
    await page.clock.setFixedTime(new Date(`${date}T10:00:00`))
    await page.goto(url)
    await btn('Not now').click()
    await page.getByText('Saved locally', { exact: true }).waitFor()
    await page.evaluate(
      ([k, tasks]) => {
        localStorage.setItem(k, JSON.stringify({ ...JSON.parse(localStorage.getItem(k)), tasks }))
      },
      [key, tasks],
    )
    await page.reload()
    await btn('Day plan').click()
    await btn('Expand Eisenhower matrix').click()
    await btn('Last 30 days').click()
    await btn(long).waitFor()
    await page.evaluate(() => document.fonts.ready)
    const initial = await raw()
    const colors = () =>
      page.evaluate(() =>
        ['.plan-card', '.plan-card > header', '.quadrant.urgent'].map(
          (selector) => getComputedStyle(document.querySelector(selector)).backgroundColor,
        ),
      )
    assert.deepEqual(await colors(), ['rgb(255, 251, 242)', 'rgb(247, 233, 195)', 'rgb(246, 241, 251)'])
    const dateBox = await page.locator('.day-date').boundingBox()
    const carry = await page.locator('.carry').boundingBox()
    assert.ok(carry.x > dateBox.x + dateBox.width && carry.x - dateBox.x - dateBox.width < 25)
    const size = async (selector) => (await page.locator(selector).first().boundingBox()).width
    const tile = await size('.date-tile')
    assert.ok(tile > 50)
    const dial = await size('.timer-face')
    const checkbox = await size('.plan-card [type=checkbox]')
    assert.equal(await scale(), 1)
    for (const target of [1.25, 0.8]) {
      for (let i = 0; i < 6; i++) await zoom(target > 1 ? -200 : 200)
      assert.equal(await scale(), target)
      assert.equal(await size('.date-tile'), tile)
      assert.equal(await size('.timer-face'), dial)
      assert.ok(Math.abs((await size('.plan-card [type=checkbox]')) - checkbox * target) < 1)
      assert.ok(await btn('Undo day edit').isDisabled())
      assert.equal(await raw(), initial)
      for (const width of [1151, 1150, 841, 840, 390, 320, 1840]) {
        await page.setViewportSize({ width, height: 1020 })
        const overflow = await page.evaluate(() =>
          [
            ...document.querySelectorAll(
              'main, .day-heading, .day-date, .daily-grid .card, .quadrant, .task-line, .focus-log, .pomodoro',
            ),
          ]
            .filter((el) => el.scrollWidth > el.clientWidth + 1)
            .map((el) => [el.className, el.scrollWidth, el.clientWidth]),
        )
        assert.deepEqual(overflow, [], `Overflow at ${width}px, scale ${target}: ${JSON.stringify(overflow)}`)
      }
      const box = await btn(long).boundingBox()
      await btn(long).press('Enter')
      const editor = page.getByLabel('Edit block title', { exact: true })
      const editing = await editor.boundingBox()
      assert.ok(Math.abs(editing.width - box.width) < 1 && Math.abs(editing.height - box.height) < 2)
      await editor.press('Escape')
      await btn(long).press('Delete')
      await page.locator('dialog[open]').waitFor()
      await reset()
      assert.equal(await scale(), target, 'Dialog must not reset Day zoom')
      await btn('Cancel').click()
    }
    await btn('Monthly plan').click()
    await page.locator('.chart-card').waitFor()
    await reset()
    await btn('Day plan').click()
    assert.equal(await scale(), 0.8)
    await page.reload()
    await btn('Day plan').click()
    assert.equal(await scale(), 0.8)
    await page.emulateMedia({ media: 'print' })
    assert.equal(await scale(), 1)
    await page.emulateMedia({ media: 'screen' })
    assert.equal(await scale(), 0.8)
    await reset()
    assert.equal(await scale(), 1)
    assert.equal(await raw(), initial)
    await btn('Expand Eisenhower matrix').click()
    await btn('Switch to dark mode').click()
    await page.locator('html[data-theme="dark"]').waitFor()
    assert.deepEqual(await colors(), ['rgb(48, 49, 46)', 'rgb(84, 73, 50)', 'rgb(48, 40, 61)'])
    assert.deepEqual(errors, [])
    console.log('PASS: device-only Day zoom, responsive task editing, independent timer, print and reset')
  } finally {
    await page.close()
  }
}
