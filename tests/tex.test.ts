import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import {
  addBar,
  addRule,
  addSeparator,
  duplicateBar,
  escapeTex,
  moveRow,
  parseTex,
  removeBar,
  removeRule,
  setToday,
  swapRows,
  updateBar,
  updateRule,
  updateSeparator,
} from '../src/tex.ts'

const tex = String.raw
const doc = (body: string, options = '') => tex`\begin{ganttchart}${options}{2}{8}${body}\end{ganttchart}`
const tasks = (source: string) => parseTex(source).rows.map((row) => row.map((bar) => bar.label))

for (const { name, rowSizes, headers, rules, dividers } of [
  { name: 'cloud-orchard', rowSizes: [2, 1], headers: 2, rules: 1, dividers: 0 },
  { name: 'moon-pears', rowSizes: [1, 1, 1], headers: 3, rules: 0, dividers: 1 },
]) {
  test(`${name}: imported rows, headers, rules and dividers survive a reversible slot edit`, () => {
    const source = readFileSync(new URL(`./fixtures/${name}.tex`, import.meta.url), 'utf8')
    const chart = parseTex(source)
    assert.deepEqual(
      chart.rows.map((row) => row.length),
      rowSizes,
    )
    assert.equal(chart.headers.length, headers)
    assert.equal(chart.rules.length, rules)
    assert.equal(chart.rows.flat().filter((bar) => bar.separator).length, dividers)

    const first = chart.rows[0][0]
    const edited = parseTex(updateBar(chart, first, { end: first.start }))
    assert.notEqual(edited.source, source)
    assert.equal(edited.rows[0][0].end, first.start)
    assert.equal(updateBar(edited, edited.rows[0][0], { end: first.end }), source)
  })
}

test('structural edits cannot silently retarget linked bars', () => {
  const c = parseTex(doc(tex`\ganttbar{Prep}{2}{3} \\ \ganttlinkedbar{Run}{5}{6}`))
  const first = c.rows[0][0]
  assert.throws(() => addBar(c, '', 4, 4, first), /link/)
  assert.throws(() => duplicateBar(c, first), /link/)
  assert.throws(() => removeBar(c, first), /link/)
  assert.throws(() => addSeparator(c), /link/)
  assert.match(updateBar(c, first, { end: 4 }), /Prep\}\{2\}\{4/)
})

test('adding, dragging and resizing a second interval all reject collisions on the same row', () => {
  const c = parseTex(doc(tex`\ganttbar{One}{2}{4} \ganttbar{}{6}{7}`))
  const [first, second] = c.rows[0]
  assert.throws(() => addBar(c, '', 4, 5, first), /overlap/)
  assert.throws(() => updateBar(c, second, { start: 3, end: 4 }), /overlap/)
  assert.throws(() => updateBar(c, first, { end: 6 }), /overlap/)
  assert.match(updateBar(c, first, { end: 5 }), /One\}\{2\}\{5/)
  const imported = parseTex(doc(tex`\ganttbar{One}{2}{4} \ganttbar{}{3}{7}`))
  assert.match(updateBar(imported, imported.rows[0][0], { label: 'Revised' }), /Revised/)
})

test('duplicate appends only the saved interval, not TeX identifiers or adjacent intervals', () => {
  const body = tex`\ganttbar[name=first,progress=60]{Plan \& test}{2}{3} \ganttbar[name=second,progress=0]{}{6}{7} % keep`
  const chart = parseTex(doc(body + '\r\n\\ganttvrule{Review}{8}'))
  const [first, second] = chart.rows[0]
  for (const bar of [first, second]) {
    const copy = parseTex(duplicateBar(chart, bar))
    assert.deepEqual(copy.rows, [chart.rows[0], [{ ...bar, label: first.label, rawLabel: first.rawLabel }]])
    assert.deepEqual(copy.rules, chart.rules)
    assert.equal(copy.source.match(/name=/g)?.length, 2)
    assert.equal(copy.source.match(/% keep/g)?.length, 1)
    assert.doesNotMatch(copy.source, /(?<!\r)\n/)
    assert.throws(() => duplicateBar(copy, bar), /does not belong/)
  }
  const divided = parseTex(addSeparator(chart))
  assert.throws(() => duplicateBar(divided, divided.rows.at(-1)![0]), /divider/)
})

test('removing the only named interval can retain its raw label on a continuation', () => {
  const c = parseTex(
    doc(tex`\ganttbar{\textbf{Field % context
work}}{2}{3} \ganttbar{}{6}{7}`),
  )
  const source = removeBar(c, c.rows[0][0], true)
  const updated = parseTex(source)
  assert.equal(updated.rows[0][0].rawLabel, c.rows[0][0].rawLabel)
  assert.equal(updated.rows[0][0].start, 6)
  assert.equal(source.split('% context').length, 2)
})

test('scans active commands, logical rows, captions and balanced arguments, preserving raw source', () => {
  const source = tex`% \begin{ganttchart}{1}{3}
\begin{figure}\caption{Unrelated}\end{figure}
\begin{figure*}
\begin {ganttchart} [today rule/.style={a={[,]}, b=4},
 % today=80,
 today = { 4 }, today label={later}, hgrid]
 {2} {8}
 \gantttitle{\small Early}{3} \gantttitle{Late}{4} \\[grid]
 \gantttitlelist{2,...,8}{1} \ganttnewline
 \\% explicit blank row
 % \ganttbar{inactive}{98}{99} \\
 \ganttbar % \ganttbar{also inactive}{1}{1}
 [bar/.style={fill=orange, name={a,b]}}, progress = 12.5]
 {\textcolor[HTML]{FF00FF}{A \& {B}} \textbf{50\%} \\ more} { 2 }{4}
 \ganttbar{}{6}{8} \\% \ganttbar{not active}{8}{9}
 \ganttbar{Repeated}{2}{2} \\ \ganttbar{Repeated}{3}{3}
 \ganttvrule [vrule/.append style={draw=purple, thick}]
 {\color{orange}{$x_{i}$}}{4}
 \ganttvrule{}{6}
\end {ganttchart}
\caption[short]{\emph{Studio} \& Garden\label{fig:garden}}
\end{figure*}
\begin{figure}\caption{Unrelated again}\end{figure}`.replaceAll('\n', '\r\n')
  const c = parseTex(source)
  assert.equal(c.source, source)
  assert.deepEqual([c.first, c.last, c.today, c.caption], [2, 8, 4, 'Studio & Garden'])
  assert.deepEqual(c.headers[0], [
    { label: 'Early', span: 3 },
    { label: 'Late', span: 4 },
  ])
  assert.deepEqual(
    c.headers[1],
    Array.from({ length: 7 }, (_, i) => ({ label: String(i + 2), span: 1 })),
  )
  assert.deepEqual(tasks(source), [[], ['A & B 50% more', ''], ['Repeated'], ['Repeated']])
  assert.equal(c.rows[1][0].progress, 12.5)
  assert.equal(c.rows[1][0].rawLabel, tex`\textcolor[HTML]{FF00FF}{A \& {B}} \textbf{50\%} \\ more`)
  assert.equal(c.rows[1][1].separator, false)
  assert.deepEqual(
    c.rules.map((r) => [r.label, r.slot]),
    [
      ['x_i', 4],
      ['', 6],
    ],
  )
  assert.deepEqual(c.warnings, [])
})

test('opaque commands, comments and verbatim examples cannot introduce bars or extra charts', () => {
  const source =
    tex`\begin{comment}\begin{ganttchart}{1}{2}\end{ganttchart}\end{comment}
\verb|\begin{ganttchart}|\begin{verbatim}\end{ganttchart}\end{verbatim}` +
    doc(tex`
\custom[stuff={a,b}]{\ganttbar{hidden}{2}{5} \\}
\ganttbar{Shop \{A\} \% \#}{3}{4} \\
\ganttbar[progress=today]{\unfamiliar{New}}{5}{5}
\ganttlink{a}{b}`)
  const c = parseTex(source)
  assert.deepEqual(tasks(source), [['Shop {A} % #'], ['New']])
  assert.match(c.warnings.join(' '), /custom/)
  assert.match(c.warnings.join(' '), /ganttlink/)
  assert.match(c.warnings.join(' '), /progress/)
  assert.match(c.warnings.join(' '), /unfamiliar/)
  assert.equal(updateBar(c, c.rows[1][0], { start: 4 }), source.replace('{5}{5}', '{4}{5}'))
  assert.throws(() => moveRow(c, 0, 1), /link/i)
})

test('supports literal and stepped title lists, without evaluating macros', () => {
  const c = parseTex(
    doc(tex`\gantttitlelist{{First, middle}, Second}{3} \\
    \gantttitlelist{8,6,...,2}{1} \\ \gantttitlelist{\from,...,\until}{1} \\`),
  )
  assert.deepEqual(
    c.headers[0].map((t) => t.label),
    ['First, middle', 'Second'],
  )
  assert.deepEqual(
    c.headers[1].map((t) => t.label),
    ['8', '6', '4', '2'],
  )
  assert.match(c.warnings.join(' '), /title list/i)
  assert.deepEqual(c.rows, [])
})

test('edits only the requested values of the requested object, not repeated or commented commands', () => {
  const bar = tex`\ganttbar [progress = { 15 }, bar/.append style={draw=brown, fill=yellow}]
 {\textbf{Memo}} { 02 % keep this
 } { 6 }`
  const source = doc(`${bar} \\\\ % keep both\n ${bar} \\\\ % \\ganttbar{Memo}{2}{6}\n`)
  const c = parseTex(source)
  const b = c.rows[1][0]
  const out = updateBar(c, b, { label: b.label, start: 3, end: 8, progress: 0 })
  const at = source.lastIndexOf(bar)
  assert.equal(
    out,
    source.slice(0, at) + source.slice(at).replace('15', '0').replace('02', '3').replace(' 6 ', ' 8 '),
  )
  assert.deepEqual(
    parseTex(out).rows.map(([x]) => [x.start, x.end, x.progress]),
    [
      [2, 6, 15],
      [3, 8, 0],
    ],
  )
  assert.equal(updateBar(c, b, { label: 'Memo', start: 2, end: 6, progress: 15 }), source)
  assert.throws(() => updateBar(c, { ...b }, { start: 4 }), /current chart/)
  assert.throws(() => removeBar(parseTex(source), b), /current chart/)
})

test('escapes plain text exactly once in both new and changed labels', () => {
  const label = 'Café & 25% #1 $5 _ {item} ~ ^ \\input{inert} \\ \\%'
  assert.equal(
    escapeTex('\\{}%$&#_^~'),
    tex`\textbackslash{}\{\}\%\$\&\#\_\textasciicircum{}\textasciitilde{}`,
  )
  let c = parseTex(addBar(parseTex(doc('')), label, 2, 8))
  assert.equal(c.rows[0][0].label, label)
  c = parseTex(updateBar(c, c.rows[0][0], { label: label + '!' }))
  assert.equal(c.rows[0][0].label, label + '!')
  c = parseTex(addRule(c, label, 5))
  assert.equal(c.rules[0].label, label)
  c = parseTex(updateRule(c, c.rules[0], { label: label + '?', slot: 7 }))
  assert.deepEqual([c.rules[0].slot, c.rules[0].label], [7, label + '?'])
})

test('an activity or continuation accepts progress at creation, including explicit zero', () => {
  const source = doc(tex`\ganttbar[custom={keep},progress=today]{A}{2}{3}`)
  const c = parseTex(source)
  const next = parseTex(addBar(c, '', 5, 6, c.rows[0][0], 0))
  assert.equal(next.source, source.replace('{2}{3}', tex`{2}{3} \ganttbar[progress=0]{}{5}{6}`))
  assert.equal(next.rows[0][1].progress, 0)
  for (const value of [12.5, 100]) {
    const added = parseTex(addBar(next, 'New & planned', 2, 4, undefined, value))
    assert.equal(added.rows[1][0].label, 'New & planned')
    assert.equal(added.rows[1][0].progress, value)
    assert.equal(updateBar(added, added.rows[1][0], { progress: null }), addBar(next, 'New & planned', 2, 4))
  }
  for (const bad of [-1, 101, NaN, Infinity]) {
    assert.throws(() => addBar(c, 'Invalid', 2, 3, undefined, bad), /Progress/)
  }
})

test('today and progress may be inserted, updated or cleared without touching style keys', () => {
  const options = tex`[
  % today=3,
  today label={not today=2}, today rule/.style={draw=gold, thick},
  today = { 7 }, % keep marker note
  vgrid]`
  const source = doc(tex`\ganttbar[bar/.style={progress=99, draw=none}, progress=0]{X}{3}{6}`, options)
  let c = parseTex(source)
  assert.equal(setToday(c, 5), source.replace(' 7 ', ' 5 '))
  assert.equal(c.rows[0][0].progress, 0)
  c = parseTex(setToday(c, null))
  assert.equal(c.today, undefined)
  for (const part of [
    '% today=3,',
    '% keep marker note',
    'today label={not today=2}',
    'today rule/.style={draw=gold, thick}',
  ]) {
    assert.ok(c.source.includes(part))
  }
  c = parseTex(setToday(c, 8))
  assert.equal(c.today, 8)
  c = parseTex(updateBar(c, c.rows[0][0], { progress: null }))
  assert.equal(c.rows[0][0].progress, undefined)
  assert.ok(c.source.includes('bar/.style={progress=99, draw=none}'))
  c = parseTex(updateBar(c, c.rows[0][0], { progress: 42.5 }))
  assert.equal(c.rows[0][0].progress, 42.5)
  const plain = doc(tex`\ganttbar{X}{3}{4}`)
  c = parseTex(setToday(parseTex(plain), 3))
  assert.equal(setToday(c, null), plain)
  c = parseTex(updateBar(c, c.rows[0][0], { progress: 1 }))
  assert.equal(updateBar(c, c.rows[0][0], { progress: null }), setToday(parseTex(plain), 3))
})

test('removing duplicate options does not reactivate a prior setting or discard comments', () => {
  const source = doc(
    tex`\ganttbar[progress=10,% prior
 progress = 20]{X}{2}{3}`,
    '[today=3,today=4,today label={keep}]',
  )
  let c = parseTex(source)
  assert.equal(c.today, 4)
  assert.equal(c.rows[0][0].progress, 20)
  c = parseTex(setToday(c, null))
  assert.equal(c.today, undefined)
  assert.ok(c.source.includes('today label={keep}'))
  c = parseTex(updateBar(c, c.rows[0][0], { progress: null }))
  assert.equal(c.rows[0][0].progress, undefined)
  assert.ok(c.source.includes('% prior'))
})

test('appends rows or intervals before rules, respecting empty rows, comments and CRLF', () => {
  const source = doc('\r\n  \\ganttbar{First}{3}{4} % old row\r\n  \\ganttvrule{}{4}\r\n')
  let c = parseTex(source)
  c = parseTex(addBar(c, '', 6, 8, c.rows[0][0]))
  assert.deepEqual(
    c.rows.map((r) => r.length),
    [2],
  )
  c = parseTex(addBar(c, 'Next', 3, 8))
  assert.deepEqual(tasks(c.source), [['First', ''], ['Next']])
  assert.ok(c.source.includes('% old row\r\n  \\ganttbar{Next}'))
  assert.doesNotMatch(c.source, /(?<!\r)\n/)
  assert.equal(c.rules.length, 1)
  c = parseTex(addSeparator(c))
  const sep = c.rows[2][0]
  assert.deepEqual([sep.label, sep.separator, sep.start, sep.end], ['', true, 2, 8])
  assert.equal(c.rows[0][1].separator, false)
  assert.equal(parseTex(addBar(c, '', 2, 8)).rows[3][0].separator, false)
  for (const input of ['', tex`\gantttitle{All}{7}`, tex`\gantttitle{All}{7}\\`]) {
    assert.deepEqual(tasks(addBar(parseTex(doc(input)), 'First', 2, 2)), [['First']])
  }
  c = parseTex(doc(tex`\ganttbar{A}{2}{2}\\ \\`))
  assert.deepEqual(tasks(addBar(c, 'B', 4, 5)), [['A'], [], ['B']])
})

test('dividers use portable TeX inks and reject arbitrary options or edits to activities', () => {
  const c = parseTex(doc(tex`\ganttbar{Task}{2}{8}`))
  const source = addSeparator(c)
  assert.match(
    source,
    /bar height=0\.05,bar top shift=0\.475,bar\/\.append style=\{fill=darkgray,draw=none\}/,
  )
  const added = parseTex(source)
  const divider = added.rows[1][0]
  assert.equal(divider.separator, true)
  for (const ink of ['darkgray', 'black', 'blue', 'green', 'red', 'magenta', 'teal']) {
    const edited = updateSeparator(added, divider, ink)
    assert.equal(edited, addSeparator(c, ink))
    const next = parseTex(edited)
    assert.deepEqual(next.rows[1][0], { ...divider, fill: ink })
    assert.equal(updateSeparator(next, next.rows[1][0], 'darkgray'), source)
  }
  for (const invalid of ['url(bad)', 'red,thin', '#abc', tex`\color{green}`]) {
    assert.throws(() => addSeparator(c, invalid), /color/)
    assert.throws(() => updateSeparator(added, divider, invalid), /color/)
  }
  assert.throws(() => updateSeparator(added, added.rows[0][0], 'teal'), /divider/)
  assert.throws(() => updateSeparator(c, divider, 'teal'), /current chart/)
})

test('divider edits patch only the effective local fill, including on a linked import', () => {
  const line = tex`\ganttbar[bar height=0.08,bar/.style={fill=blue,draw=none},
    bar/.append style={fill = { gray!20 }, % keep fill=gray!20
      other={fill=gray!20}},name={custom}]{}{2}{8}`.replaceAll('\n', '\r\n')
  const source = doc(line + ' \\\\\r\n' + line + tex`\ganttlink{a}{b}`, '[bar/.style={fill=gray!20}]')
  const chart = parseTex(source)
  const second = chart.rows[1][0]
  assert.equal(updateSeparator(chart, second, 'gray!20'), source)
  const changed = updateSeparator(chart, second, 'teal')
  const at = source.lastIndexOf(line)
  assert.equal(changed, source.slice(0, at) + source.slice(at).replace(' gray!20 ', ' teal '))
  const next = parseTex(changed)
  assert.deepEqual(next.rows[0], chart.rows[0])
  assert.deepEqual(next.rows[1][0], { ...second, fill: 'teal' })
})

test('removes a single interval or row, not adjacent bars, rules, blank rows or comments', () => {
  const source = doc(tex`\ganttbar{A}{2}{3} \ganttbar{B}{4}{4} \\ % row
 \\ \ganttbar{C}{4}{5} \ganttnewline[grid] % preserve
 \ganttbar{D}{7}{7} \ganttvrule{}{7}`)
  let c = parseTex(source)
  c = parseTex(removeBar(c, c.rows[0][0]))
  assert.deepEqual(tasks(c.source), [['B'], [], ['C'], ['D']])
  c = parseTex(removeBar(c, c.rows[2][0]))
  assert.deepEqual(tasks(c.source), [['B'], [], ['D']])
  c = parseTex(removeBar(c, c.rows[2][0]))
  assert.deepEqual(tasks(c.source), [['B'], []])
  assert.ok(c.source.includes('% row') && c.source.includes('% preserve'))
  assert.equal(c.rules.length, 1)
})

test('rule edits use identity and preserve nested labels when changing only the slot', () => {
  const rule = tex`\ganttvrule[vrule/.style={draw=blue, thick}]{\textcolor{blue}{$z^2$}}{5}`
  const source = doc(rule + '\n' + rule)
  const c = parseTex(source)
  assert.equal(updateRule(c, c.rules[0], { slot: 3, label: 'z^2' }), source.replace('{5}', '{3}'))
  assert.equal(removeRule(c, c.rules[1]), doc(rule + '\n'))
  assert.throws(() => updateRule(c, { ...c.rules[0] }, { slot: 4 }), /current chart/)
  assert.equal(parseTex(addRule(c, '', 8)).rules.length, 3)
})

test('milestone inks are written as named TeX colors, never arbitrary CSS or options', () => {
  const c = parseTex(doc(tex`\ganttvrule{Start}{2}`, '[vrule/.style={draw=red,thick,dashed}]'))
  for (const color of ['black', 'blue', 'green', 'red', 'magenta', 'teal']) {
    const source = addRule(c, 'Check & review', 5, color)
    assert.ok(source.includes(tex`\ganttvrule[vrule/.append style={draw=${color}}]{Check \& review}{5}`))
    const added = parseTex(source)
    const rule = added.rules[1]
    assert.deepEqual([rule.color, rule.thickness, rule.style], [color, 'thick', 'dashed'])
    assert.equal(updateRule(added, rule, { color }), source)
  }
  for (const color of ['url(bad)', 'red,thin', 'inherit', '#000', String.raw`\color{green}`]) {
    assert.throws(() => addRule(c, '', 4, color), /color/)
    assert.throws(() => updateRule(c, c.rules[0], { color }), /color/)
  }
  const updated = updateRule(c, c.rules[0], { color: 'teal' })
  assert.equal(updated, c.source.replace('\\ganttvrule', tex`\ganttvrule[vrule/.append style={draw=teal}]`))
  assert.equal(parseTex(updated).rules[0].color, 'teal')
})

test('changing an existing milestone ink edits only its effective local draw value', () => {
  const rule = tex`\ganttvrule [vrule/.style={draw=red, thick, dotted},
    vrule/.append style={draw = { blue }, % keep this comment
      custom={draw=green}, ultra thin}, other={draw=red}]
    {\textcolor{red}{Review}}{5}`.replaceAll('\n', '\r\n')
  const source = doc(rule + '\r\n' + rule)
  const c = parseTex(source)
  const changed = updateRule(c, c.rules[0], { color: 'magenta' })
  assert.equal(changed, source.replace(' blue ', ' magenta '))
  const next = parseTex(changed)
  assert.deepEqual(next.rules[0], { ...c.rules[0], color: 'magenta' })
  assert.deepEqual(next.rules[1], c.rules[1])
  assert.equal(updateRule(next, next.rules[0], { color: 'blue' }), source)
})

test('opaque milestone styles and trailing comments survive adding and then changing a local override', () => {
  const original = tex`\ganttvrule[vrule/.style={draw=\customInk, dashed, thick}, extra={a,b}, % note
  ]{\emph{Review}}{4}`
  const c = parseTex(doc(original))
  assert.equal(updateRule(c, c.rules[0], { slot: 5 }), c.source.replace('{4}', '{5}'))
  const changed = updateRule(c, c.rules[0], { color: 'green' })
  assert.equal(changed, c.source.replace(']', 'vrule/.append style={draw=green}]'))
  const next = parseTex(changed)
  assert.deepEqual(next.rules[0], { ...c.rules[0], color: 'green' })
  const again = updateRule(next, next.rules[0], { color: 'blue', slot: 6 })
  assert.equal(again, changed.replace('draw=green', 'draw=blue').replace('{4}', '{6}'))
})

test('swaps adjacent command blocks, not comments, and refuses unsafe moves', () => {
  const a = tex`\ganttbar{A}{2}{3} \ganttbar{}{5}{6}`
  const b = tex`\ganttbar{B}{3}{8}`
  const between = ' \\\\ % first\n% section\n  '
  const source = doc(a + between + b)
  const moved = moveRow(parseTex(source), 0, 1)
  assert.equal(moved, doc(b + between + a))
  assert.equal(moveRow(parseTex(moved), 1, -1), source)
  assert.throws(() => moveRow(parseTex(source), 0, -1), /adjacent/)
  const commented = doc(a.replace(' ', ' % keep\n ') + between + b)
  assert.throws(() => moveRow(parseTex(commented), 1, -1), /comment/)
  assert.throws(() => moveRow(parseTex(doc('\\\\' + b)), 1, -1), /task rows/)
})

test('nonadjacent swaps leave intervening rows, comments, rules and row endings in place', () => {
  const first = tex`\ganttbar{A}{2}{3} \ganttbar{}{5}{6}`
  const middle = tex` \\ % first
  \ganttbar[progress=5]{Grouped}{4}{5} \\
  \ganttvrule{Check}{4}
  `
  const last = tex`\ganttbar{\emph{B}}{2}{8}`
  const c = parseTex(doc(first + middle + last))
  const moved = swapRows(c, 0, 2)
  assert.equal(moved, doc(last + middle + first))
  assert.equal(swapRows(parseTex(moved), 2, 0), c.source)
  for (const bad of [-1, 0.5, 3, Infinity, NaN]) {
    assert.throws(() => swapRows(c, 0, bad), /inside this chart/)
    assert.throws(() => swapRows(c, bad, 2), /inside this chart/)
  }
  assert.throws(() => swapRows(c, 0, 0), /different rows/)
  assert.throws(() => swapRows(parseTex(doc(first + middle + last + tex`\ganttlink{a}{b}`)), 0, 2), /links/)
})

test('bounds slot counts and aggregate title expansion before large grids can be created', () => {
  const wide = (body: string) => tex`\begin{ganttchart}{1}{10000}${body}\end{ganttchart}`
  assert.equal(parseTex(wide('')).last, 10000)
  assert.throws(() => parseTex(wide('').replace('{10000}', '{10001}')), /10,000 time slots/)
  assert.throws(
    () => parseTex(wide(tex`\gantttitlelist{1,...,10000}{1}\\`.repeat(11))),
    /100,000 title cells/,
  )
})

test('rejects malformed source and invalid numeric ranges instead of silently clipping', () => {
  const invalid: [string, RegExp][] = [
    ['% ' + doc(''), /no ganttchart/i],
    [doc('') + doc(''), /multiple/i],
    [tex`\begin{ganttchart}{2}{8}`, /missing/i],
    [tex`\end{ganttchart}`, /unexpected/i],
    [tex`\begin{ganttchart}{9}{8}\end{ganttchart}`, /range/i],
    [tex`\begin{ganttchart}{2026-01-01}{2026-02-01}\end{ganttchart}`, /whole number/i],
    [doc('', '[today=9]'), /today/i],
    [doc('', '[today=3days]'), /today/i],
    [doc(tex`\ganttbar{Bad}{2.5}{6}`), /bar start/i],
    [doc(tex`\ganttbar{Bad}{6}{3}`), /before/i],
    [doc(tex`\ganttbar{Bad}{1}{3}`), /bar start/i],
    [doc(tex`\ganttbar{Bad}{4}{9}`), /bar end/i],
    [doc(tex`\ganttbar{Missing}{2}`), /end slot/i],
    [doc(tex`\ganttbar{Open{2}{3}`), /unclosed/i],
    ['{' + doc(tex`\custom{unclosed`) + '}', /unclosed/i],
    [doc(tex`\ganttbar[progress=180]{X}{2}{3}`), /progress/i],
    [doc(tex`\ganttbar[bad{X}{2}{3}`), /option list/i],
    [doc(tex`\gantttitle{X}{0}`), /span/i],
    [doc(tex`\gantttitlelist{1,...,500000000}{1}`), /title list/i],
    [doc(tex`\ganttvrule{x}{8xx}`), /rule slot/i],
    [doc(tex`\ganttvrule{}{9}`), /rule slot/i],
  ]
  for (const [source, error] of invalid) assert.throws(() => parseTex(source), error)
  const c = parseTex(doc(tex`\ganttbar{A}{2}{6}\ganttvrule{}{4}`))
  assert.throws(() => updateBar(c, c.rows[0][0], { start: 8 }), /before/i)
  assert.throws(() => updateBar(c, c.rows[0][0], { progress: NaN }), /progress/i)
  assert.throws(() => addBar(c, 'X', 2, 8.5), /bar end/i)
  assert.throws(() => setToday(c, 0), /today/i)
  assert.throws(() => addRule(c, '', Infinity), /rule slot/i)
  assert.throws(() => updateRule(c, c.rules[0], { slot: 1 }), /rule slot/i)
})
