import { chromium } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import { mkdirSync } from 'node:fs'
import { strict as assert } from 'node:assert'
import { blank, makePlan, snapshotOf } from '../src/workspace.ts'
import { template } from '../src/horizons.ts'
import { addBar, parseTex, addRule } from '../src/tex.ts'
import { planZoom, renderedScale } from './planZoom.mjs'

// Keep the TeX source order different from the slot order. K2 and K4 coincide.
function withCaptions(source) {
  return source.replace(
    String.raw`\end{ganttchart}`,
    String.raw`\ganttvrule{$K_{3}$}{21}
\ganttvrule{$K_{1}$}{19}
\ganttvrule{$K_{2}$}{20}
\ganttvrule{$K_{4}$}{20}
\ganttvrule{Opening checkpoint for the winter observation project}{1}
\ganttvrule{Finish the observation}{${parseTex(source).last}}
\end{ganttchart}`,
  )
}
async function checkCaptions(root, { packed = true, hitTest = false } = {}) {
  const { left, right, top, boxes } = await root.locator('.timeline').evaluate((el) => ({
    left: el.querySelector('.chart-headers').getBoundingClientRect().left,
    right: el.getBoundingClientRect().right,
    top: el.querySelector('.chart-rows').getBoundingClientRect().bottom,
    boxes: [...el.querySelectorAll('.guide-label button')].map((button) => {
      const r = button.getBoundingClientRect()
      return {
        ...r.toJSON(),
        text: button.textContent,
        sub: button.querySelector('i sub')?.textContent,
        reachable: [r.left + 2, r.right - 2].every((x) =>
          button.contains(document.elementFromPoint(x, r.top + r.height / 2)),
        ),
      }
    }),
  }))
  for (const [i, box] of boxes.entries()) {
    assert.ok(box.width && box.left >= left && box.right <= right, `${box.text} stays on the paper`)
    if (hitTest) assert.ok(box.reachable, `Both sides of ${box.text} receive pointer events`)
    for (const other of boxes.slice(i + 1)) {
      const apart = box.right <= other.left || other.right <= box.left
      assert.ok(
        apart || box.bottom <= other.top || other.bottom <= box.top,
        `${box.text} overlaps ${other.text}`,
      )
    }
  }
  const math = boxes.filter((b) => b.sub)
  assert.deepEqual(
    math.map((b) => b.sub),
    ['3', '1', '2', '4'],
  )
  const [third, first, second, duplicate] = math
  assert.ok(boxes.some((b) => b.text === 'TODAY'))
  assert.ok(boxes.find((b) => b.text.startsWith('Opening')).height > first.height, 'Long caption wraps')
  assert.ok(boxes.find((b) => b.text.startsWith('Finish')).right > right - 4, 'Last caption uses end margin')
  assert.ok(duplicate.top >= second.bottom, 'Coincident milestones stack')
  if (packed) {
    assert.ok(first.top >= top && first.top < top + first.height, 'Immediately below the chart')
    assert.equal(second.top, first.top)
    assert.equal(third.top, first.top)
  } else {
    assert.ok(first.right > second.left && second.top >= first.bottom, 'Adjacent captions stack when crowded')
  }
}

// Use fictional plans for layout proofs. No archived personal files go into this PDF.
const browser = await chromium.launch({
  channel: process.env.MRP_BROWSER || (process.platform === 'win32' ? 'msedge' : 'chrome'),
})
try {
  mkdirSync('build', { recursive: true })
  const p = await browser.newPage({ viewport: { width: 1366, height: 840 } })
  await p.clock.setFixedTime(new Date('2028-01-12T12:00:00'))
  const w = blank('2028-01-12')
  w.welcome = false
  w.chartTheme = 'dark'
  w.reviews = []
  const monthly = w.plans.find((plan) => plan.layer === 'monthly')
  monthly.source = withCaptions(addBar(parseTex(monthly.source), 'Observation', 1, 12))
  for (const month of ['2027-12', '2028-01', '2028-02']) {
    let source = template('monthly', month, 31, month + '-14')
    for (let i = 1; i <= 16; i++) source = addBar(parseTex(source), 'Activity ' + i, i, i + 7)
    source = addRule(parseTex(source), 'First checkpoint', 7)
    const plan = makePlan('monthly', 'Sample projects', withCaptions(source))
    w.snapshots.unshift(snapshotOf(plan, 'Midpoint of the month', month + '-14'))
  }
  await p.addInitScript((v) => {
    const key = 'multi-resolution-planning.workspace'
    if (!localStorage.getItem(key)) localStorage.setItem(key, v)
  }, JSON.stringify(w))
  await p.goto(pathToFileURL(resolve('dist/index.html')).href)
  await planZoom(p)
  const chart = p.locator('.plans .chart-card')
  assert.equal(await chart.count(), 1)
  assert.equal(
    await p.locator('.plan-examples').count(),
    0,
    'Existing workspace without a preview preference',
  )
  assert.equal(await p.locator('.inline-history .snapshot').count(), 3)
  assert.match(await p.locator('.snapshot .chart-caption').first().innerText(), /Feb 14, 2028/)
  await p.evaluate(() => document.fonts.ready)
  const snapshot = p.locator('.snapshot').first()
  await checkCaptions(snapshot)
  assert.equal(await snapshot.locator('.guide-label button:enabled').count(), 0)
  await checkCaptions(chart, { hitTest: true })
  const captions = chart.locator('.guide-label button')
  const first = captions.filter({ hasText: 'K1' })
  const third = captions.filter({ hasText: 'K3' })
  const from = await third.boundingBox()
  const to = await first.boundingBox()
  await p.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await p.mouse.down()
  await p.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 4 })
  assert.equal(await third.getAttribute('data-slot'), '19')
  assert.ok((await first.boundingBox()).y > to.y, 'The drag preview displaces the coincident label')
  await p.keyboard.press('Escape')
  await p.mouse.up()
  assert.equal(await third.getAttribute('data-slot'), '21')
  await checkCaptions(chart, { hitTest: true })
  const zoomOut = chart.getByRole('button', { name: 'Zoom out' })
  await zoomOut.click()
  await checkCaptions(chart, { hitTest: true })
  for (let i = 0; i < 4; i++) await zoomOut.click() // 25%
  await checkCaptions(chart, { packed: false, hitTest: true })
  await p.emulateMedia({ media: 'print' })
  await checkCaptions(chart)
  await p.emulateMedia({ media: 'screen' })
  await checkCaptions(chart, { packed: false })
  await chart.getByRole('button', { name: /Reset zoom/ }).click()
  await checkCaptions(chart, { hitTest: true })
  console.log('PASS: math captions align, stack, remain clickable and reflow on drag, cancel, zoom and print')
  const sizes = await p
    .locator('.snapshot .timeline-scroll')
    .evaluateAll((els) => els.map((e) => [e.scrollWidth, e.clientWidth, e.scrollHeight, e.clientHeight]))
  assert.equal(sizes.length, 3)
  for (const [w, maxW, h, maxH] of sizes) {
    assert.equal(w, maxW)
    assert.equal(h, maxH)
  }
  const paper = () =>
    p
      .locator('.snapshot .viz-root')
      .evaluateAll((rows) => rows.map((el) => getComputedStyle(el).backgroundColor))
  assert.deepEqual(await paper(), Array(3).fill('rgb(24, 24, 24)'))
  await p.screenshot({ path: 'build/history.png' })
  await chart.getByRole('button', { name: 'Full screen', exact: true }).click()
  const reader = p.locator('.chart-expanded.reading')
  await reader.waitFor()
  await chart.locator('.timeline-scroll').hover()
  await p.mouse.wheel(0, 630)
  await p.waitForFunction(() => document.querySelector('.chart-expanded').scrollTop > 400)
  assert.ok(
    await reader.locator('.reader-strip').evaluate((el) => Math.abs(el.getBoundingClientRect().top) < 2),
  )
  await p.screenshot({ path: 'build/history-reader.png' })
  const title = reader.locator('.snapshot h3').nth(1)
  await title.evaluate((el) => el.scrollIntoView({ block: 'center' }))
  const { x, y } = await title.boundingBox()
  await title.dispatchEvent('wheel', { ctrlKey: true, deltaY: 200, clientX: x + 5, clientY: y + 5 })
  const overview = await renderedScale(snapshot)
  assert.ok(overview < 100)
  assert.equal(await renderedScale(chart), overview)
  assert.equal(await renderedScale(reader.locator('.reader-strip')), 100)
  assert.ok(Math.abs((await title.boundingBox()).y - y) < 4, 'Keep the historical card under the pointer')
  await p.getByRole('button', { name: 'Exit full screen', exact: true }).click()
  await reader.waitFor({ state: 'detached' })
  assert.equal(await renderedScale(chart), overview)
  await p.evaluate(() => {
    window.print = () => {}
  })
  await p.getByRole('button', { name: 'Print history' }).click()
  await p.locator('.print-history').waitFor()
  await p.emulateMedia({ media: 'print' })
  assert.deepEqual(await paper(), Array(3).fill('rgb(255, 255, 255)'))
  assert.equal(await renderedScale(snapshot), 100)
  await checkCaptions(snapshot)
  const file = await p.pdf({ path: 'build/history.pdf', preferCSSPageSize: true, printBackground: true })
  const count = file.toString('latin1').match(/\/Type\s*\/Page\b/g)?.length
  assert.equal(count, 3, 'The three 16-row snapshots should fit on three landscape pages')
  await p.emulateMedia({ media: 'screen' })
  assert.equal(await renderedScale(snapshot), overview)
  console.log('PASS: Current and saved plans scale and scroll together; history prints at normal size')
} finally {
  await browser.close()
}
