import assert from 'node:assert/strict'

export async function verticalBars(browser, url, key) {
  const page = await browser.newPage({ viewport: { width: 1600, height: 1100 } })
  page.setDefaultTimeout(6000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const button = (name, scope = page) => scope.getByRole('button', { name, exact: true })
  const chart = page.locator('.chart-card')
  const undo = button('Undo chart edit')
  const redo = button('Redo chart edit')
  const saved = () => page.getByText('Saved locally', { exact: true }).waitFor()
  // Keep the intervals nested by row: each accessible label includes dates and progress.
  const rows = (scope = chart) =>
    scope
      .locator('.row-tracks')
      .evaluateAll((tracks) =>
        tracks.map((track) => Array.from(track.querySelectorAll('.mark'), (bar) => bar.ariaLabel)),
      )
  async function drag(from, to, action) {
    await from.scrollIntoViewIfNeeded()
    const box = await from.boundingBox()
    const x = box.x + box.width / 2
    const y = box.y + box.height / 2
    const target = typeof to === 'number' ? null : await to.boundingBox()
    const endX = target ? target.x + target.width / 2 : x + to
    const endY = target ? target.y + target.height / 2 : y
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(endX, endY, { steps: 6 })
    if (action === 'return') await page.mouse.move(endX, y, { steps: 3 })
    if (action === 'escape') await page.keyboard.press('Escape')
    await page.mouse.up()
    assert.equal(await page.locator('dialog[open]').count(), 0, 'A drag must not open the editor')
  }
  try {
    await page.clock.setFixedTime(new Date('2027-01-01T10:00:00'))
    await page.goto(url)
    await button('Not now').click()
    await button('Hide Example Goals').click()
    await saved()
    await page.evaluate((k) => {
      const workspace = JSON.parse(localStorage.getItem(k))
      for (const plan of workspace.plans) {
        plan.source = plan.source.replace(
          '\\end{ganttchart}',
          String.raw`\ganttbar{Sketch}{1}{2} \ganttbar[progress=40]{}{4}{6} \\
\ganttbar{Check}{3}{5} \\
\ganttbar{Publish}{6}{8} \\
\ganttbar{Archive}{7}{9}
\end{ganttchart}`,
        )
        plan.groups = [{ id: 'other', name: 'Other', rows: [3] }]
        if (plan.layer !== 'monthly') plan.groups.unshift({ id: 'work', name: 'Work', rows: [0, 1, 2] })
      }
      localStorage.setItem(k, JSON.stringify(workspace))
    }, key)
    await page.reload()
    const bars = chart.locator('.mark')
    for (const tab of ['Long-term vision', 'Short-term projects', 'Monthly plan']) {
      await button(tab).click()
      await bars.last().waitFor()
      const initial = await rows()
      const [sketch, check, publish, archive] = initial
      const swapped = [publish, check, sketch, archive]
      // Grab the second interval and skip an intervening row, with horizontal drift.
      const from = bars.nth(1)
      const to = bars.nth(3)
      if (tab === 'Long-term vision') {
        await button('Save snapshot').click()
        await button('Save snapshot', page.locator('dialog')).click()
        const snapshot = page.locator('.snapshot')
        const frozen = snapshot.locator('.mark')
        await drag(frozen.nth(1), frozen.nth(3))
        assert.deepEqual(await rows(snapshot), initial)
        await drag(from, bars.last())
        assert.deepEqual(await rows(), initial, 'Cross-group drop')
        await drag(from, to, 'return')
        assert.deepEqual(await rows(), initial, 'Return to source at a different date')
        await drag(from, to, 'escape')
        assert.deepEqual(await rows(), initial, 'Escape before release')
        assert.ok(await undo.isDisabled())
      }
      await drag(from, to)
      assert.deepEqual(await rows(), swapped, tab)
      await undo.click()
      assert.deepEqual(await rows(), initial)
      assert.ok(await undo.isDisabled())
      await redo.click()
      assert.deepEqual(await rows(), swapped)
      assert.ok(await redo.isDisabled())
    }
    const check = bars.nth(1)
    const day = (await check.boundingBox()).width / 3
    await drag(check, day)
    assert.match(await check.getAttribute('aria-label'), /Check · Jan 4 – Jan 6/)
    await drag(check.locator('[data-handle="end"]'), day)
    assert.match(await check.getAttribute('aria-label'), /Check · Jan 4 – Jan 7/)
    await saved()
    assert.deepEqual(errors, [])
    console.log('PASS: Gantt row swaps, undo/redo, rejected and cancelled drops, snapshot, move and resize')
  } finally {
    await page.close()
  }
}
