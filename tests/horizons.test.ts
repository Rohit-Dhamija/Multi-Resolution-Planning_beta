import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  axisFor,
  extendMonths,
  extensionHint,
  intervalBounds,
  liveSource,
  monthLimit,
  slotKey,
  template,
  titles,
} from '../src/horizons.ts'
import {
  addBar,
  addRule,
  addSeparator,
  parseTex,
  setToday,
  todaySetting,
  updateBar,
  type Chart,
} from '../src/tex.ts'

const tex = String.raw
const widths = (c: Chart) => c.headers.map((row) => row.reduce((total, cell) => total + cell.span, 0))

test('only a new vision on a month axis follows its start for one inclusive year', () => {
  const chart = parseTex(template('vision', '2027-01', 60, '2027-01-01'))
  const axis = axisFor('vision', chart)
  assert.equal(intervalBounds(chart, axis, 1, 'vision').autoEnd, 12)
  assert.equal(intervalBounds(chart, axis, 3, 'vision').autoEnd, 14)
  assert.equal(intervalBounds(chart, axis, 3).autoEnd, undefined) // Edit or add another interval
  assert.equal(intervalBounds(chart, axis, 3, 'projects').autoEnd, undefined)
  const days = parseTex(template('monthly', '2027-01', 0, '2027-01-01'))
  assert.equal(intervalBounds(days, axisFor('monthly', days), 3, 'monthly').autoEnd, undefined)
  const custom = parseTex(tex`\begin{ganttchart}{2}{30}\end{ganttchart}`)
  assert.deepEqual(intervalBounds(custom, axisFor('vision', custom), 3, 'vision'), {
    limit: 30,
    autoEnd: undefined,
  })
})

test('a suggested vision end can extend on save but respects calendar and custom header limits', () => {
  const source = template('vision', '2027-01', 3, '2027-01-01')
  const chart = parseTex(source)
  const axis = axisFor('vision', chart)
  const { autoEnd } = intervalBounds(chart, axis, 3, 'vision')
  assert.equal(autoEnd, 14)
  assert.equal(chart.last, 3)
  const extended = parseTex(extendMonths(chart, autoEnd))
  assert.equal(slotKey(axisFor('vision', extended), extended.last), '2028-02')
  assert.equal(intervalBounds(chart, axis, 9999, 'vision').autoEnd, 10_000)
  const late = parseTex(template('vision', '9999-10', 1, '9999-10-01'))
  assert.deepEqual(intervalBounds(late, axisFor('vision', late), 1, 'vision'), { limit: 3, autoEnd: 3 })
  const fixed = parseTex(source.replace('% Plan', tex`\gantttitle{Other}{3} \\`))
  assert.deepEqual(intervalBounds(fixed, axisFor('vision', fixed), 2, 'vision'), { limit: 3, autoEnd: 3 })
})

test('a short plan extends repeatedly across quarters without changing the original or its marker', () => {
  const source = template('vision', '2027-01', 3, '2027-02-14', { name: 'Garden', start: 1, end: 3 })
  const original = parseTex(source)
  let chart = original
  for (let n = 1; n <= 6; n++) {
    chart = parseTex(extendMonths(chart))
    const axis = axisFor('vision', chart)
    assert.equal(slotKey(axis, 1), '2027-01')
    assert.equal(slotKey(axis, chart.last), `${2027 + n}-03`)
    assert.deepEqual(widths(chart), [chart.last, chart.last, chart.last])
    assert.equal(chart.caption, `Jan 2027 -- Mar ${2027 + n}`)
    assert.equal(chart.today, 2)
    assert.deepEqual(chart.rows, original.rows)
  }
  assert.equal(original.source, source)
  assert.equal(original.last, 3)
  assert.equal(original.caption, 'Jan 2027 -- Mar 2027')
})

test('the next year is editable and dividers stay full width without stretching activities or milestones', () => {
  let chart = parseTex(template('vision', '2027-01', 60, '2027-01-01'))
  chart = parseTex(addBar(chart, 'One activity', 1, 60))
  chart = parseTex(addRule(chart, 'Checkpoint', 60))
  chart = parseTex(addSeparator(chart))
  chart = parseTex(setToday(chart, 40))
  let next = parseTex(extendMonths(chart))
  assert.equal(next.last, 72)
  assert.deepEqual(next.rows[0], chart.rows[0])
  assert.deepEqual(next.rules, chart.rules)
  assert.equal(next.today, 40)
  assert.equal(next.rows[1][0].separator, true)
  assert.equal(next.rows[1][0].end, 72)
  next = parseTex(addBar(next, 'New activity', 61, 72))
  assert.equal(slotKey(axisFor('vision', next), next.rows[2][0].start), '2032-01')
  assert.equal(slotKey(axisFor('vision', next), next.rows[2][0].end), '2032-12')
})

test('clearing a styled activity name does not turn it into a divider or extend its dates', () => {
  for (const options of [
    'bar/.append style={fill=blue}',
    'bar/.append style={fill=blue,draw=none},progress=40',
  ]) {
    const source = template('vision', '2027-01', 3, '2027-01-01').replace(
      '% Plan',
      tex`\ganttbar[${options}]{Task}{1}{3}`,
    )
    const original = parseTex(source)
    const edit = parseTex(updateBar(original, original.rows[0][0], { label: '' }))
    assert.equal(edit.rows[0][0].separator, false)
    assert.deepEqual(parseTex(extendMonths(edit)).rows, edit.rows)
  }
})

test('extend exactly through a chosen future month, even from an older single month or partial quarter', () => {
  for (const [start, count] of [
    ['2019-02', 1],
    ['2027-11', 14],
    ['2031-04', 9],
  ] as const) {
    const item = { name: 'Plan & prepare', start: 1, end: count }
    const now = `${start}-08`
    const chart = parseTex(template('projects', start, count, now, item))
    const extended = extendMonths(chart, 421)
    assert.equal(extended, template('projects', start, 421, now, item))
    const updated = parseTex(extended)
    const changed = parseTex(updateBar(updated, updated.rows[0][0], { end: 421 }))
    assert.equal(changed.rows[0][0].end, 421)
    assert.equal(axisFor('projects', changed)?.start, start)
  }
})

test('a two-row imported calendar retains authored LaTeX, hidden marker, rules, comments and CRLF', () => {
  const source =
    '﻿' +
    tex`% \begin{ganttchart}{1}{9}
\begin{figure}
\begin{ganttchart}[today=2, today label=, today label font=\color{red},
 today rule/.style={draw=blue, thick}]{1}{ 3 % final slot
 }
  \gantttitle[title/.style={draw=green}]{\textbf{2025}}{ 3 } % heading
  \\
  \gantttitle{Q4}{3} \\
  % \ganttbar{inactive}{1}{3}
  \ganttbar[progress=23]{\emph{Field work}}{1}{2} \ganttbar{}{3}{3}
  \custom{\gantttitle{2020}{12}}
  \ganttvrule[vrule/.append style={draw=green, ultra thin, dotted}]{}{3}
\end{ganttchart}
\caption{\emph{Oct 2025 -- Dec 2025}}
\end{figure}`.replaceAll('\n', '\r\n')
  const current = parseTex(source)
  const next = parseTex(extendMonths(current))
  assert.deepEqual(widths(next), [15, 15])
  assert.equal(slotKey(axisFor('projects', next), next.last), '2026-12')
  assert.deepEqual(next.rows, current.rows)
  assert.deepEqual(next.rules, current.rules)
  assert.deepEqual(
    [next.today, next.todayLabel, next.todayColor, next.todayThickness],
    [2, '', 'blue', 'thick'],
  )
  assert.deepEqual(
    [next.rules[0].color, next.rules[0].thickness, next.rules[0].style],
    ['green', 'ultra thin', 'dotted'],
  )
  assert.ok(next.source.startsWith('﻿% \\begin{ganttchart}{1}{9}'))
  assert.ok(next.source.includes('{ 15 % final slot\r\n }'))
  assert.ok(next.source.includes(tex`\gantttitle[title/.style={draw=green}]{\textbf{2025}}{ 3 } % heading`))
  assert.ok(next.source.endsWith(source.slice(source.indexOf('  % \\ganttbar'))))
  assert.doesNotMatch(next.source, /(?<!\r)\n/)
})

test('partial title spans grow in place, lists are not rewritten, and no marker is invented', () => {
  const source = tex`\begin{ganttchart}{1}{2}
\gantttitle{2027}{ 02 % keep
 } \\
\gantttitle{Q1}{2} \\
\gantttitlelist{1,2}{1} \\
\end{ganttchart}`
  const next = parseTex(extendMonths(parseTex(source), 4))
  assert.equal(next.today, undefined)
  assert.ok(next.source.includes('{ 4 % keep\n }'))
  assert.ok(next.source.includes(tex`\gantttitlelist{1,2}{1}`))
  assert.deepEqual(next.headers[1], [
    { label: 'Q1', span: 3 },
    { label: 'Q2', span: 1 },
  ])
  assert.equal(slotKey(axisFor('projects', next), 4), '2027-04')
})

test('custom or daily horizons do not acquire guessed month titles', () => {
  const original = template('projects', '2027-01', 3, '2027-01-01')
  for (const source of [
    tex`\begin{ganttchart}{2}{10}\end{ganttchart}`,
    template('monthly', '2028-02', 0, '2028-02-20'),
    original.replace('{Q1}', '{Season}'),
    original.replace('% Plan', tex`\gantttitle{Other}{3} \\`),
    original.replace('% Plan', tex`\gantttitlecalendar{year}`),
  ]) {
    const chart = parseTex(source)
    assert.match(extensionHint(chart, axisFor('projects', chart)) ?? '', /LaTeX/)
    assert.throws(() => extendMonths(chart), /LaTeX/)
    assert.equal(chart.source, source)
  }
})

test('month growth stops at the slot and calendar limits before generating oversized headers', () => {
  assert.equal(monthLimit('2027-01'), 10_000)
  assert.throws(() => template('vision', '2027-01', 10_001, '2027-01-01'), /10,000/)
  const small = parseTex(template('vision', '2027-01', 3, '2027-01-01'))
  for (const end of [2, 3, 3.1, 10_001, Infinity, NaN]) assert.throws(() => extendMonths(small, end))
  const large = parseTex(extendMonths(small, 10_000))
  assert.equal(large.last, 10_000)
  assert.throws(() => extendMonths(large), /10,000/)
  const late = parseTex(template('projects', '9999-10', 1, '9999-10-10'))
  const final = parseTex(extendMonths(late))
  assert.equal(slotKey(axisFor('projects', final), final.last), '9999-12')
  assert.throws(() => extendMonths(final), /December 9999/)
})

test('new calendars use blue TODAY, gray activities and reversible light blue progress', () => {
  assert.deepEqual(titles, {
    vision: 'Long-term vision',
    projects: 'Short-term projects',
    monthly: 'Monthly plan',
    daily: 'Day plan',
  })
  for (const layer of ['vision', 'projects', 'monthly'] as const) {
    const item = { name: 'Activity', start: 1, end: 2 }
    const source = template(layer, '2031-03', 36, '2031-03-17', item)
    const chart = parseTex(source)
    assert.deepEqual(
      [chart.todayLabel, chart.todayColor, chart.today],
      ['TODAY', 'blue', layer === 'monthly' ? 17 : 1],
    )
    assert.ok(source.includes(tex`today label font=\small\bfseries\color{blue}`))
    assert.ok(source.includes('bar incomplete/.append style={fill=gray!75}'))
    const plain = chart.rows[0][0]
    assert.equal(plain.fill, 'gray!75')
    assert.equal(plain.progress, undefined)
    const edited = parseTex(updateBar(chart, plain, { progress: 12.5 }))
    assert.equal(edited.rows[0][0].fill, 'blue!20')
    assert.equal(updateBar(edited, edited.rows[0][0], { progress: null }), source)
    const added = parseTex(addBar(chart, 'Start', 2, 3, undefined, 0))
    assert.equal(added.rows[1][0].progress, 0)
    assert.equal(added.rows[1][0].fill, 'blue!20')
    const divided = parseTex(addSeparator(added))
    assert.equal(divided.rows[2][0].fill, 'darkgray')
    assert.equal(divided.rows[2][0].separator, true)
    assert.deepEqual(divided.warnings, [])
  }
})

test('off-axis Today color edits do not invent a date and follow the real calendar back into view', () => {
  for (const layer of ['vision', 'projects', 'monthly'] as const) {
    const fresh = template(layer, '2027-01', 12, '2026-12-30')
    const colored = setToday(parseTex(fresh), null, 'teal')
    assert.equal(colored, fresh.replace('draw=blue', 'draw=teal').replace('color{blue}', 'color{teal}'))
    assert.equal(liveSource(layer, colored, '2026-12-31'), colored)
    assert.equal(parseTex(colored).today, undefined)
    const first = parseTex(liveSource(layer, colored, '2027-01-01'))
    assert.deepEqual([first.today, first.todayColor, first.todayLabel], [1, 'teal', 'TODAY'])
    const later = parseTex(liveSource(layer, first.source, '2027-01-18'))
    assert.equal(later.today, layer === 'monthly' ? 18 : 1)
    assert.equal(later.todayColor, 'teal')
    assert.equal(first.today, 1)
    assert.equal(setToday(parseTex(colored), null, 'blue'), fresh)
  }
})

test('changing Today ink patches only the active line and matching literal font color', () => {
  const source = tex`\begin{ganttchart}[
  % today label font=\color{blue},
  today={ 02 }, today label={\textbf{Review}},
  today rule/.style={draw=red, ultra thick, dotted},
  today rule/.append style={draw={ blue }, % note
    extra={draw=blue}},
  today label font={\small\color{ blue }\bfseries}, other={\color{blue}}]{1}{4}
  \ganttvrule[vrule/.append style={draw=blue}]{Milestone}{2}
\end{ganttchart}`.replaceAll('\n', '\r\n')
  const chart = parseTex(source)
  assert.equal(setToday(chart, 2, 'blue'), source)
  const recolored = setToday(chart, 2, 'magenta')
  assert.equal(recolored, source.replaceAll(' blue ', ' magenta '))
  const changed = parseTex(recolored)
  assert.equal(changed.todayColor, 'magenta')
  assert.equal(changed.todayThickness, 'ultra thick')
  assert.equal(changed.todayStyle, 'dotted')
  assert.deepEqual(changed.rules, chart.rules)
  assert.equal(setToday(changed, 2, 'blue'), source)
  assert.equal(setToday(chart, 3, 'magenta'), recolored.replace(' 02 ', ' 3 '))
})

test('Today overrides preserve opaque styles and unrelated label colors without stacking new overrides', () => {
  for (const font of [tex`\custom{\color{blue}}`, tex`\color{red}`, tex`\color{blue}\color{red}`]) {
    const source = tex`\begin{ganttchart}[today=3, today label={}, today label font=${font},
    today rule/.style={draw=\ink, dashed}, % keep
    ]{1}{4}\end{ganttchart}`
    const changed = setToday(parseTex(source), 3, 'blue')
    assert.equal(changed, source.replace(']', 'today rule/.append style={draw=blue}]'))
    const next = setToday(parseTex(changed), 3, 'teal')
    assert.equal(next, changed.replace('draw=blue', 'draw=teal'))
    assert.equal(parseTex(next).todayLabel, '')
    assert.equal(parseTex(next).todayStyle, 'dashed')
  }
  const plain = parseTex(tex`\begin{ganttchart}{1}{4}\end{ganttchart}`)
  const placed = parseTex(setToday(plain, 2, 'red'))
  assert.deepEqual([placed.today, placed.todayColor], [2, 'red'])
  const hidden = parseTex(setToday(placed, null, 'teal'))
  assert.deepEqual([hidden.today, hidden.todayColor], [undefined, 'teal'])
  for (const bad of ['red,thin', 'url(bad)', tex`\color{green}`, '#fff', '']) {
    assert.throws(() => setToday(plain, null, bad), /color/)
  }
})

test('automatic month markers patch only the slot, preserving custom styles, comments and CRLF', () => {
  const source = tex`\begin{ganttchart}[
  % today=3,
  today = { 02 }, % keep this note
  today label=, today rule/.style={draw=\myInk, thick, dotted},
  custom={today=1}]{1}{3}
  \gantttitle{2027}{3} \\
  \gantttitle{Q1}{3} \\
  \ganttbar{\emph{Read}}{2}{3}
\end{ganttchart}`.replaceAll('\n', '\r\n')
  assert.equal(liveSource('projects', source, '2027-02-28'), source)
  assert.equal(liveSource('projects', source, '2027-03-01'), source.replace(' 02 ', ' 3 '))
  assert.equal(liveSource('vision', source, '2027-01-01'), source.replace(' 02 ', ' 1 '))
  for (const day of ['2026-12-31', '2027-04-01']) {
    const outside = liveSource('projects', source, day)
    assert.equal(outside, source.replace('today = { 02 },', ''))
    assert.equal(parseTex(outside).today, undefined)
  }
  const custom = source.replace('{Q1}', '{Season}')
  assert.equal(liveSource('projects', custom, '2027-01-01'), custom)
  assert.equal(liveSource('monthly', source, '2027-01-01'), source)
})

test('automatic day markers appear only inside a recognized calendar month, including leap day', () => {
  const feb = template('monthly', '2028-02', 0, '2028-01-31')
  assert.equal(liveSource('monthly', feb, '2028-01-31'), feb)
  const leap = liveSource('monthly', feb, '2028-02-29')
  assert.equal(parseTex(leap).today, 29)
  assert.equal(parseTex(liveSource('monthly', leap, '2028-03-01')).today, undefined)
  const hidden = leap.replace('today=29', 'today={ none }')
  assert.equal(todaySetting(parseTex(feb)), undefined)
  assert.equal(todaySetting(parseTex(hidden)), 'none')
  assert.equal(todaySetting(parseTex(leap)), 29)
  assert.equal(liveSource('monthly', hidden, '2028-03-01'), hidden)
  assert.equal(liveSource('monthly', hidden, '2028-02-01'), hidden.replace(' none ', ' 1 '))
  const unknown = leap.replace('February 2028', 'Sprint 1')
  assert.equal(liveSource('monthly', unknown, '2028-03-01'), unknown)
})

test('imported color metadata accepts literal names, not arbitrary styles', () => {
  const source = tex`\begin{ganttchart}[today=2,today label={\textbf{Review}},
  today rule/.style={draw={url(bad)}, dashed},bar/.style={fill=red},vrule/.style={draw=black}]{1}{3}
  \ganttbar{A}{1}{2} \\
  \ganttbar[bar/.append style={fill={blue}, inner={fill=orange}}]{B}{2}{3} \\
  \ganttbar[bar/.style={fill=\macro}]{C}{1}{3} \\
  \ganttbar[bar/.append style={fill=teal!5,draw=none}]{}{1}{3} \\
  \ganttbar[bar/.style={fill=red!101}]{D}{1}{3}
  \ganttvrule[vrule/.append style={ultra thick}]{Check}{1}
  \ganttvrule[vrule/.style={draw=red!20!black}]{Review}{2}
\end{ganttchart}`
  const chart = parseTex(source)
  assert.deepEqual([chart.todayLabel, chart.todayStyle, chart.todayColor], ['Review', 'dashed', undefined])
  assert.deepEqual(
    chart.rows.flat().map((bar) => bar.fill),
    ['red', 'blue', undefined, 'teal!5', undefined],
  )
  assert.deepEqual(
    chart.rules.map((r) => r.color),
    ['black', undefined],
  )
  assert.equal(chart.rules[0].thickness, 'ultra thick')
  assert.equal(chart.source, source)
})
