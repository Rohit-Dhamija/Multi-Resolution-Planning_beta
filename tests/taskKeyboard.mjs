import assert from 'node:assert/strict'

const day = '2027-01-01'
const task = (title, extra = {}) => ({
  id: title,
  title,
  kind: 'task',
  done: false,
  note: '',
  steps: [],
  ...extra,
})
const rows = [
  task('Workshop', {
    kind: 'toggle',
    done: true,
    note: 'Bring pencils',
    copiedFrom: 'prior',
    steps: [task('Supplies', { kind: 'toggle', steps: [task('Paper')] }), task('Tickets')],
  }),
  task('Packing'),
  task('Archive', { moved: true, hours: '1' }),
  task('Lunch', { kind: 'heading', meal: 'lunch' }),
  task('Walk'),
  task('Dinner', { kind: 'heading', meal: 'dinner' }),
].map((item) => ({ ...item, place: day }))
rows.push(
  task('Queue', { place: 'both' }),
  task('Hidden', { place: 'both', done: true }),
  task('Call', { place: 'both' }),
)

export async function taskKeyboard(browser, url, key) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(6000)
  const btn = (name) => page.getByRole('button', { name, exact: true })
  const field = (name) => page.getByLabel(name, { exact: true })
  const focused = (locator) => locator.and(page.locator(':focus')).waitFor()
  const press = (key) => page.keyboard.press(key)
  const undo = () => press('ControlOrMeta+z')
  const redo = () => press(process.platform === 'darwin' ? 'Meta+Shift+z' : 'Control+y')
  const saved = () => page.getByText('Saved locally', { exact: true }).waitFor()
  const tasks = async () => {
    await saved()
    return page.evaluate((k) => JSON.parse(localStorage.getItem(k)).tasks, key)
  }
  const editor = field('Edit block title')
  const draft = field('New task title')
  const enterDraft = async (name) => {
    await focused(draft)
    assert.equal(await draft.inputValue(), '')
    await draft.fill(name)
    await press('Enter')
    await focused(draft)
  }
  try {
    await page.clock.setFixedTime(new Date(`${day}T10:30:00`))
    await page.goto(url)
    await btn('Not now').click()
    await saved()
    await page.evaluate(
      ([k, tasks]) => {
        localStorage.setItem(k, JSON.stringify({ ...JSON.parse(localStorage.getItem(k)), tasks }))
      },
      [key, rows],
    )
    await page.reload()
    await btn('Day plan').click()

    // A nested Parallel propagates through blanks, but even an explicit zero takes priority.
    const summary = page
      .locator('.task-line')
      .filter({ has: btn('Workshop') })
      .locator('.task-subtotal')
    const tickets = field('Deep work hours for Tickets')
    for (const expected of ['– h', 'Parallel', '0 h']) {
      if (expected === 'Parallel') await field('Time mode for Paper').selectOption('parallel')
      if (expected === '0 h') await tickets.fill('0')
      assert.equal(await summary.innerText(), expected)
      await btn('Collapse Workshop').click()
      assert.equal(await summary.innerText(), expected)
      await btn('Expand Workshop').click()
    }
    await tickets.fill('0.75')
    await btn('Workshop').press('ArrowDown')
    await focused(btn('Supplies'))
    await btn('Collapse Workshop').click()
    await btn('Workshop').press('ControlOrMeta+Enter')
    await focused(btn('Workshop'))
    assert.ok(!(await field('Workshop').isChecked()))
    await press('Enter')
    await editor.fill('Uncommitted')
    await press('ControlOrMeta+Enter')
    await focused(editor)
    assert.equal(await editor.inputValue(), 'Uncommitted')
    assert.ok(await field('Workshop').isChecked())
    await press('Escape')
    await focused(btn('Workshop'))
    assert.ok(await btn('Supplies').isHidden())
    await press('ArrowDown')
    await focused(btn('Packing'))
    await press('ArrowDown') // skip moved history, meal controls and heading
    await focused(btn('Walk'))
    await press('ArrowUp')
    await focused(btn('Packing'))
    const folded = await tasks()
    await btn('Walk').press('ControlOrMeta+Shift+ArrowUp')
    await btn('Walk').press('Tab')
    assert.ok(await btn('Walk').evaluate((el) => el !== document.activeElement))
    assert.deepEqual(await tasks(), folded)

    await btn('Workshop').press('ControlOrMeta+d')
    await focused(btn('Workshop').nth(1))
    const duplicated = await tasks()
    const copy = duplicated[1]
    assert.ok(copy.done && copy.folded)
    assert.equal(copy.note, 'Bring pencils')
    assert.equal(copy.copiedFrom, undefined)
    assert.equal(copy.steps[0].steps[0].parallel, true)
    assert.equal(copy.steps[1].hours, '0.75')
    assert.deepEqual(await summary.allInnerTexts(), ['0.75 h', '0.75 h'])
    assert.equal(await page.locator('.hours-total').innerText(), '2.5 h')
    await undo()
    assert.deepEqual(await tasks(), folded)
    await redo()
    assert.deepEqual(await tasks(), duplicated)
    await undo()
    assert.deepEqual(await tasks(), folded)
    await btn('Expand Workshop').click()
    const original = await tasks()

    // First click selects, second edits near the pointer. Text shortcuts must stay local.
    await btn('Packing').click()
    assert.equal(await page.locator('.task-line.selected button.task-label').innerText(), 'Packing')
    await btn('Packing').click({ position: { x: 4, y: 8 } })
    await focused(editor)
    assert.ok(
      await editor.evaluate(
        (el) => el.selectionStart === el.selectionEnd && el.selectionEnd < el.value.length,
      ),
    )
    // Dispatch cancelable keys rather than reading or replacing the system clipboard.
    assert.ok(
      await editor.evaluate((el) =>
        ['x', 'v', 'z', 'y'].every((key) =>
          el.dispatchEvent(
            new KeyboardEvent('keydown', { key, ctrlKey: true, bubbles: true, cancelable: true }),
          ),
        ),
      ),
    )
    await editor.dispatchEvent('keydown', { key: 'Enter', isComposing: true })
    await press('Shift+Enter')
    await focused(editor)
    await press('Escape')
    assert.deepEqual(await tasks(), original)

    // One edit must save the live prefix and a fresh suffix after the whole subtree.
    await btn('Workshop').press('Enter')
    await editor.fill('Prepare   Route via town')
    await editor.evaluate((el) => el.setSelectionRange(8, 8))
    await press('Enter')
    await focused(editor)
    assert.deepEqual(await editor.evaluate((el) => [el.value, el.selectionStart, el.selectionEnd]), [
      'Route via town',
      0,
      0,
    ])
    await press('Escape')
    await focused(btn('Route via town'))
    const split = await tasks()
    assert.notEqual(split[1].id, original[0].id)
    assert.deepEqual(split, [
      { ...original[0], title: 'Prepare' },
      task('Route via town', { id: split[1].id, place: day }),
      ...original.slice(1),
    ])
    await undo()
    assert.deepEqual(await tasks(), original)
    await redo()
    assert.deepEqual(await tasks(), split)
    await btn('Route via town').press('Enter')
    await editor.evaluate((el) => el.setSelectionRange(6, 9))
    await press('Enter')
    await focused(editor)
    await press('Escape')
    await editor.waitFor({ state: 'hidden' })
    assert.equal(
      (await tasks())
        .slice(1, 3)
        .map((t) => t.title)
        .join(' '),
      'Route via town',
    )
    await undo()
    assert.deepEqual(await tasks(), split)

    await btn('Route via town').press('Enter')
    await editor.evaluate((el) => el.setSelectionRange(0, 0))
    await press('Enter')
    await focused(draft)
    assert.deepEqual(await tasks(), split)
    await enterDraft('Above')
    await press('Enter') // empty draft exits without an extra undo step
    await draft.waitFor({ state: 'hidden' })
    assert.deepEqual(
      (await tasks()).slice(0, 3).map((t) => t.title),
      ['Prepare', 'Above', 'Route via town'],
    )
    await undo()
    assert.deepEqual(await tasks(), split)
    await btn('Prepare').press('Enter')
    await focused(editor)
    await page.keyboard.insertText(' kit')
    await press('Enter')
    await enterDraft('Print')
    await press('Tab')
    await enterDraft('Bind')
    await press('Shift+Tab')
    await enterDraft('File')
    await press('Escape')
    await draft.waitFor({ state: 'hidden' })
    const created = await tasks()
    assert.deepEqual(
      created.slice(0, 4).map((t) => t.title),
      ['Prepare kit', 'Print', 'File', 'Route via town'],
    )
    assert.deepEqual(
      created[1].steps.map((t) => t.title),
      ['Bind'],
    )
    await btn('Prepare kit').hover()
    await btn('Add task after Prepare kit').click()
    await focused(draft)
    await draft.fill('Discard')
    await press('Escape')
    await draft.waitFor({ state: 'hidden' })
    await redo() // the new branch must have cleared the insertion above
    assert.deepEqual(await tasks(), created)
    await undo()
    assert.deepEqual(
      await tasks(),
      created.filter((t) => t.title !== 'File'),
    )
    await redo()
    assert.deepEqual(await tasks(), created)

    await btn('File').press('Tab')
    await focused(btn('File'))
    assert.equal((await tasks())[1].steps.at(-1).title, 'File')
    await press('Escape')
    await press('Shift+Tab')
    assert.ok(await btn('File').evaluate((el) => el !== document.activeElement))
    await btn('File').press('Shift+Tab')
    await focused(btn('File'))
    assert.deepEqual(await tasks(), created)
    await btn('Print').press('ControlOrMeta+Shift+ArrowDown')
    await focused(btn('Print'))
    assert.deepEqual((await tasks()).slice(1, 3), [created[2], created[1]])
    await press('ControlOrMeta+Shift+ArrowUp')
    await focused(btn('Print'))
    assert.deepEqual(await tasks(), created)

    const pending = page.locator('.task.pending-cut')
    await btn('Print').press('ControlOrMeta+x')
    await pending.waitFor()
    assert.deepEqual(await tasks(), created)
    await press('Escape')
    await pending.waitFor({ state: 'hidden' })
    await btn('File').press('ControlOrMeta+v')
    assert.deepEqual(await tasks(), created)
    await btn('Print').press('ControlOrMeta+x')
    await btn('Bind').press('ControlOrMeta+v') // no cycles
    assert.deepEqual(await tasks(), created)
    await press('Escape')
    await btn('Print').press('ControlOrMeta+x')
    await btn('File').press('ControlOrMeta+v')
    await pending.waitFor({ state: 'hidden' })
    assert.deepEqual((await tasks()).slice(1, 3), [created[2], created[1]])
    await undo()
    assert.deepEqual(await tasks(), created)

    await btn('Expand Eisenhower matrix').click()
    // The copy belongs immediately before the filtered-out completed sibling, not after it.
    await btn('Queue').press('ControlOrMeta+d')
    await focused(btn('Queue').nth(1))
    const matrix = (await tasks()).filter((t) => t.place === 'both')
    const [queue, duplicate] = matrix
    assert.notEqual(duplicate.id, queue.id)
    assert.deepEqual(duplicate, { ...queue, id: duplicate.id })
    assert.deepEqual(
      matrix.map((t) => t.title),
      ['Queue', 'Queue', 'Hidden', 'Call'],
    )
    assert.ok(await btn('Hidden').isHidden())
    await undo()
    assert.deepEqual(await tasks(), created)

    // Moving logged work off the day must leave the original time and move only unfinished work.
    await btn('Prepare kit').press('ControlOrMeta+Enter')
    const logged = await tasks()
    await btn('Prepare kit').press('ControlOrMeta+x')
    await btn('Queue').press('ControlOrMeta+v')
    const transferred = await tasks()
    assert.deepEqual(transferred[0], { ...logged[0], moved: true })
    const continuation = transferred.filter((t) => t.place === 'both' && !t.done)[1]
    assert.equal(continuation.copiedFrom, logged[0].id)
    assert.equal(continuation.steps[1].hours, undefined)
    assert.equal(continuation.steps[0].steps[0].parallel, undefined)
    await undo()
    assert.deepEqual(await tasks(), logged)
    await btn('Queue').press('ArrowDown')
    await focused(btn('Call'))
    await press('Enter')
    await editor.fill('Call tomorrow')
    await press('ControlOrMeta+Enter')
    await focused(btn('Queue'))
    assert.ok(await editor.isHidden())
    assert.ok((await tasks()).some((t) => t.done && t.title === 'Call tomorrow'))
    await undo()
    assert.deepEqual(await tasks(), logged)
    await btn('Call').waitFor()
    assert.ok(await editor.isHidden(), 'undo must not reopen a filtered task’s stale title editor')
    await btn('Call').press('ControlOrMeta+Enter')
    await focused(btn('Queue'))
    assert.ok(await btn('Call').isHidden())
    const filtered = await tasks()
    await press('ControlOrMeta+x')
    await btn('Add task after Dinner').press('ControlOrMeta+v')
    const moved = await tasks()
    assert.deepEqual(moved.filter((t) => t.place === day).at(-1), task('Queue', { place: day }))
    await btn('Queue').focus()
    await undo()
    assert.deepEqual(await tasks(), filtered)
    await redo()
    assert.deepEqual(await tasks(), moved)
    assert.deepEqual(errors, [])
    console.log(
      'PASS: task title splits, drafts, keyboard navigation and tree moves, folded time summaries and exact redo',
    )
  } finally {
    await page.close()
  }
}
