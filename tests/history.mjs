import { chromium } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import { mkdirSync } from 'node:fs'
import { strict as assert } from 'node:assert'
import { blank, makePlan, snapshotOf } from '../src/workspace.ts'
import { template } from '../src/horizons.ts'
import { addBar, parseTex, addRule } from '../src/tex.ts'

// Use fictional plans for layout proofs. No archived personal files go into this PDF.
const browser = await chromium.launch({
  channel: process.env.MRP_BROWSER || (process.platform === 'win32' ? 'msedge' : 'chrome'),
})
try {
  mkdirSync('build', { recursive: true })
  const p = await browser.newPage({ viewport: { width: 1366, height: 840 } })
  const w = blank('2028-01-12')
  w.welcome = false
  w.chartTheme = 'dark'
  w.reviews = []
  for (const month of ['2027-12', '2028-01', '2028-02']) {
    let source = template('monthly', month, 31, month + '-14')
    for (let i = 1; i <= 16; i++) source = addBar(parseTex(source), 'Activity ' + i, i, i + 7)
    source = addRule(parseTex(source), 'First checkpoint', 7)
    const plan = makePlan('monthly', 'Sample projects', source)
    w.snapshots.unshift(snapshotOf(plan, 'Midpoint of the month', month + '-14'))
  }
  await p.addInitScript(
    (v) => localStorage.setItem('multi-resolution-planning.workspace', v),
    JSON.stringify(w),
  )
  await p.goto(pathToFileURL(resolve('dist/index.html')).href)
  await p.getByRole('button', { name: 'Monthly plan', exact: true }).click()
  const chart = p.locator('.plans > .chart-card')
  assert.equal(await chart.count(), 1)
  assert.equal(
    await p.locator('.plan-examples').count(),
    0,
    'Existing workspace without a preview preference',
  )
  assert.equal(await p.locator('.inline-history .snapshot').count(), 3)
  assert.match(await p.locator('.snapshot .chart-caption').first().innerText(), /Feb 14, 2028/)
  await p.evaluate(() => document.fonts.ready)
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
  await p.getByRole('button', { name: 'Exit full screen', exact: true }).click()
  await reader.waitFor({ state: 'detached' })
  await p.evaluate(() => {
    window.print = () => {}
  })
  await p.getByRole('button', { name: 'Print history' }).click()
  await p.locator('.print-history').waitFor()
  await p.emulateMedia({ media: 'print' })
  assert.deepEqual(await paper(), Array(3).fill('rgb(255, 255, 255)'))
  const file = await p.pdf({ path: 'build/history.pdf', preferCSSPageSize: true, printBackground: true })
  const count = file.toString('latin1').match(/\/Type\s*\/Page\b/g)?.length
  assert.equal(count, 3, 'The three 16-row snapshots should fit on three landscape pages')
  console.log('PASS: Three complete plans scroll as one document and print on three separate pages')
} finally {
  await browser.close()
}
