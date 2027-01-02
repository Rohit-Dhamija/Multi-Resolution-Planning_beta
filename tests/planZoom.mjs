import assert from 'node:assert/strict'

// A wide element gives a reliable rendered/layout ratio even with integer offsetWidth.
export const renderedScale = (element) =>
  element.evaluate((el) => Math.round((100 * el.getBoundingClientRect().width) / el.offsetWidth))

const wheel = (target, deltaY, options = {}) =>
  target.dispatchEvent('wheel', { ctrlKey: true, deltaY, ...options })

export async function planZoom(page) {
  const button = (name) => page.getByRole('button', { name, exact: true })
  const chart = page.locator('.chart-card')
  const timeline = chart.locator('.timeline-scroll')
  const scale = () => renderedScale(timeline)
  const axis = chart.getByRole('button', { name: /Reset zoom/ })
  const workspace = () => page.evaluate(() => localStorage.getItem('multi-resolution-planning.workspace'))
  const initial = await workspace()
  const size = async () => (await chart.locator('.toggle-fullscreen').boundingBox()).width
  const normal = await size()
  for (const [tab, target, limit] of [
    ['Long-term vision', '.page-heading h1', 50],
    ['Short-term projects', '.chart-card .toolbar', 125],
  ]) {
    await button(tab).click()
    assert.equal(await scale(), 100)
    for (let i = 0; i < 8; i++) await wheel(page.locator(target), limit < 100 ? 200 : -200)
    assert.equal(await scale(), limit)
    assert.ok(Math.abs((await size()) - (normal * limit) / 100) < 1)
    assert.equal(await renderedScale(page.locator('.topbar')), 100)
    assert.equal(await axis.innerText(), '100%')
    assert.ok(await button('Undo chart edit').isDisabled())
  }
  await button('Monthly plan').click()
  assert.equal(await scale(), 100)
  await wheel(chart.locator('.timeline-nav'), 200)
  const smaller = await scale()
  assert.ok(smaller < 100)
  // Hit the actual page gutter rather than dispatching to a child of .plans.
  await chart.evaluate((el) => {
    const { left, top } = el.getBoundingClientRect()
    const clientX = left - 5
    const clientY = top + 20
    const options = { clientX, clientY, bubbles: true, cancelable: true, ctrlKey: true, deltaY: 200 }
    document.elementFromPoint(clientX, clientY).dispatchEvent(new WheelEvent('wheel', options))
  })
  const monthly = await scale()
  assert.ok(monthly < smaller)
  assert.equal(await axis.innerText(), '100%')
  const snapshot = page.locator('.snapshot').first()
  assert.equal(await renderedScale(snapshot), monthly)
  await wheel(snapshot.locator('.timeline-scroll'), -160)
  assert.ok(parseInt(await snapshot.locator('.zoom-controls').innerText()) > 100)
  assert.equal(await scale(), monthly)
  assert.equal(await axis.innerText(), '100%')
  await button('New task').click()
  const dialog = page.locator('dialog[open]')
  assert.equal(await renderedScale(dialog), 100)
  await wheel(dialog, -160)
  await page.keyboard.press('Control+0')
  assert.equal(await scale(), monthly)
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'detached' })
  await page.reload()
  assert.equal(await workspace(), initial, 'Overview and read-only axis zoom leave the workspace intact')
  assert.equal(await scale(), 50)
  await page.keyboard.press('Meta+0')
  assert.equal(await scale(), 100)
  await button('Short-term projects').click()
  assert.equal(await scale(), 125)
  await button('Monthly plan').click()
  assert.equal(await scale(), monthly)
  assert.equal(await snapshot.locator('.zoom-controls').innerText(), '100%')
  console.log('PASS: per-tab overview limits, gutters, reload, modal isolation and read-only zoom')

  await page.evaluate(() => document.fonts.ready)
  const bar = chart.locator('.mark')
  await bar.hover()
  const box = await bar.boundingBox()
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  const tip = await page.getByRole('tooltip').boundingBox()
  assert.ok(Math.abs(tip.x + tip.width / 2 - x) < 3, 'Tooltip follows the rendered bar')
  assert.ok(tip.y + tip.height < box.y && tip.y + tip.height > box.y - 15)
  await page.mouse.down()
  await page.mouse.move(x + box.width / 4, y, { steps: 4 }) // 3 days on a 12-day bar
  assert.match(await bar.getAttribute('aria-label'), /Jan 4 – Jan 15/)
  await wheel(bar, -160, { buttons: 1 })
  await wheel(chart.locator('.toolbar'), -160, { buttons: 1 })
  assert.equal(await axis.innerText(), '100%')
  assert.equal(await scale(), monthly)
  await page.mouse.move(x, y)
  await page.mouse.up()
  assert.equal(await workspace(), initial)

  const day = chart.locator('.slots:nth-child(2) > span').nth(10)
  const center = async () => {
    const { x, width } = await day.boundingBox()
    return x + width / 2
  }
  const clientX = Math.round(await center())
  await wheel(day, -160, { clientX })
  await chart.locator('.pan-next').waitFor()
  const zoomed = await axis.innerText()
  assert.ok(parseInt(zoomed) > 100)
  assert.equal(await scale(), monthly)
  assert.ok(Math.abs((await center()) - clientX) < 2, 'Keep the pointed date fixed while zooming')
  await timeline.press('Home')
  const start = await center()
  await timeline.press('ArrowRight')
  assert.ok(Math.abs(start - (await center()) - (await day.boundingBox()).width) < 2)
  await chart.getByText(/^Jan 2 –/).waitFor()
  const beforePan = await center()
  await wheel(timeline, 80, { ctrlKey: false, shiftKey: true })
  assert.ok(Math.abs(beforePan - (await center()) - 80) < 2, 'Shift+wheel moves in screen pixels')
  await page.keyboard.press('Control+0')
  assert.equal(await scale(), 100)
  assert.equal(await axis.innerText(), zoomed, 'Overview reset leaves the editable date axis alone')
  await axis.click()
  console.log('PASS: scaled bar drag, tooltip, pointer-anchored date zoom, keyboard and Shift+wheel pan')
}
