export type Bar = {
  label: string
  rawLabel: string
  start: number
  end: number
  separator: boolean
  progress?: number
  fill?: string
}

export const milestoneColors: readonly string[] = ['black', 'blue', 'green', 'red', 'magenta', 'teal']
// Use a standard xcolor name for the slate line so standalone charts need no custom color definitions.
export const defaultSeparatorColor = 'darkgray'
export const separatorColors: readonly string[] = [defaultSeparatorColor, ...milestoneColors]

export type Rule = {
  label: string
  rawLabel: string
  slot: number
  color?: string
  thickness?: string
  style?: string
}

export type Chart = {
  source: string
  first: number
  last: number
  today?: number
  todayColor?: string
  todayLabel?: string
  todayThickness?: string
  todayStyle?: string
  headers: { label: string; span: number }[][]
  rows: Bar[][]
  rules: Rule[]
  warnings: string[]
  caption: string
}

// Half-open UTF-16 offsets into the original source. Groups include their delimiters.
type Span = { from: number; to: number }
type Option = { field: Span; key: string; value: Span }
type Options = { after: number; brackets?: Span; fields: Option[] }
type BarSite = Span & { options: Options; fill?: Span; label: Span; start: Span; end: Span; row: number }
type RuleSite = Span & { options: Options; draw?: Span; label: Span; slot: Span }
type Sites = {
  source: string
  text: string
  options: Options
  todayDraw?: Span
  lastSlot: Span
  caption?: Span
  headerEnds: (Span & { width?: Span })[]
  customTitles: boolean
  bars: Map<Bar, BarSite>
  rules: Map<Rule, RuleSite>
  rows: { terminator?: Span; mixed: boolean }[]
  lastRow: Span
  end: number
  linked: boolean
}

// Metadata belongs to one parse only; labels and even entire commands may repeat.
const locations = new WeakMap<Chart, Sites>()
export const maxSlots = 10_000
const slice = (s: string, r: Span) => s.slice(r.from, r.to)
const inside = (r: Span): Span => ({ from: r.from + 1, to: r.to - 1 })
const controlsAndComments = /\\(?:[a-zA-Z@]+|[\s\S])|%[^\r\n]*/g

function mask(source: string): string {
  // Consume control symbols first: \% is literal, while \\% ends a row before a comment.
  // Keep offsets intact, including those after non-BMP characters and CRLFs.
  const tokens =
    /\\begin\s*\{(comment|verbatim\*?)\}[\s\S]*?\\end\s*\{\1\}|\\verb\*?([^a-zA-Z\s])[^\r\n]*?\2|\\(?:[a-zA-Z@]+|[\s\S])|%[^\r\n]*/g
  return source.replace(tokens, (token, env, verb) =>
    env || verb || token[0] === '%' ? token.replace(/[^\r\n]/g, ' ') : token,
  )
}

function skip(s: string, pos: number): number {
  while (pos < s.length && /\s/.test(s[pos])) pos++
  return pos
}

function trim(s: string, r: Span): Span {
  let { from, to } = r
  while (from < to && /\s/.test(s[from])) from++
  while (to > from && /\s/.test(s[to - 1])) to--
  return { from, to }
}

function controlEnd(s: string, from: number): number {
  let i = from + 1
  while (i < s.length && /[a-zA-Z@]/.test(s[i])) i++
  return i === from + 1 ? i + 1 : i
}

// Braces protect commas, square brackets, and row breaks. Backslash control symbols
// such as \{, \} and \\ are indivisible, even several groups deep.
function group(s: string, pos: number, what: string, open = '{'): Span {
  const from = skip(s, pos)
  if (s[from] !== open) throw new Error(`Expected ${what} in ${open === '{' ? 'braces' : 'brackets'}.`)
  let braces = open === '{' ? 1 : 0
  let brackets = open === '[' ? 1 : 0
  for (let i = from + 1; i < s.length; i++) {
    if (s[i] === '\\') i = controlEnd(s, i) - 1
    else if (s[i] === '{') braces++
    else if (s[i] === '}') {
      if (--braces < 0) throw new Error(`Unexpected closing brace in ${what}.`)
    } else if (!braces && s[i] === '[') brackets++
    else if (!braces && s[i] === ']') brackets--
    if (!braces && !brackets) return { from, to: i + 1 }
  }
  throw new Error(`Unclosed ${what}. Check its braces and brackets.`)
}

function optional(s: string, pos: number): Span | undefined {
  const from = skip(s, pos)
  return s[from] === '[' ? group(s, from, 'option list', '[') : undefined
}

function fields(s: string, r: Span): Span[] {
  const result: Span[] = []
  let from = r.from
  for (let i = from; i < r.to; i++) {
    if (s[i] === '\\') i = controlEnd(s, i) - 1
    else if (s[i] === '{' || s[i] === '[') i = group(s, i, 'list item', s[i]).to - 1
    else if (s[i] === ',') {
      result.push(trim(s, { from, to: i }))
      from = i + 1
    }
  }
  result.push(trim(s, { from, to: r.to }))
  return result
}

function unbrace(s: string, range: Span): Span {
  let r = trim(s, range)
  while (s[r.from] === '{' && group(s, r.from, 'value').to === r.to) r = trim(s, inside(r))
  return r
}

function optionFields(s: string, range: Span): Option[] {
  return fields(s, range).map((field) => {
    const raw = slice(s, field)
    const equals = raw.indexOf('=')
    const key = raw.split('=', 1)[0].trim().replace(/\s+/g, ' ')
    const value = unbrace(s, { from: equals < 0 ? field.to : field.from + equals + 1, to: field.to })
    return { field, key, value }
  })
}

function readOptions(s: string, pos: number): Options {
  const brackets = optional(s, pos)
  if (!brackets) return { after: pos, fields: [] }
  return { after: brackets.to, brackets, fields: optionFields(s, inside(brackets)) }
}

function option(opts: Options, key: string): Span | undefined {
  return opts.fields.findLast((entry) => entry.key === key)?.value
}

// Project literal TikZ settings only. Never expose arbitrary option values as CSS.
type Paint = {
  draw?: string
  localDraw?: Span
  fill?: string
  localFill?: Span
  thickness?: string
  style?: string
}
function paint(s: string, opts: Options, name: string, inherited?: Paint): Paint {
  // A local color edit must never modify a chart-wide style shared by other elements.
  let result: Paint = { ...inherited, localDraw: undefined, localFill: undefined }
  function read({ key, value }: Option) {
    if (key === 'draw' || key === 'fill') {
      const color = slice(s, value)
      const literal = key === 'fill' ? /^[a-zA-Z]+(?:!(?:100|[1-9]?\d))?$/ : /^[a-zA-Z]+$/
      result[key] = literal.test(color) ? color : undefined
      if (key === 'draw') result.localDraw = milestoneColors.includes(color) ? value : undefined
      else result.localFill = result.fill ? value : undefined
    } else if (/^(?:(?:ultra |very )?(?:thin|thick)|semithick)$/.test(key)) result.thickness = key
    else if (/^(solid|dashed|dotted)$/.test(key)) result.style = key
  }
  for (const entry of opts.fields) {
    if (entry.key === `${name}/.style` || entry.key === `${name}/.append style`) {
      if (entry.key === `${name}/.style`) result = {}
      try {
        optionFields(s, entry.value).forEach(read)
      } catch {
        // Opaque style syntax must not make a previously readable chart unopenable.
      }
    } else if (inherited) read(entry)
  }
  return result
}

// The display projection is deliberately not a macro expander. Raw TeX stays in
// the source (and in rawLabel), including wrappers, comments and math delimiters.
const symbols = new Map(
  Object.entries({
    textbackslash: '\\',
    textasciicircum: '^',
    textasciitilde: '~',
    textbar: '|',
    ldots: '…',
    dots: '…',
    LaTeX: 'LaTeX',
    TeX: 'TeX',
    times: '×',
    pm: '±',
    to: '→',
    rightarrow: '→',
    leq: '≤',
    geq: '≥',
    quad: ' ',
    qquad: ' ',
    newline: ' ',
  }),
)
const styles = new Set(
  (
    'tiny scriptsize footnotesize small normalsize large Large LARGE huge Huge ' +
    'text textbf textit textsl textsc textrm textsf texttt textnormal emph underline mbox ' +
    'bf it rm sl sc tt sf bfseries mdseries itshape slshape scshape upshape normalfont ' +
    'rmfamily sffamily ttfamily mathbf mathit mathrm mathsf mathtt mathcal mathbb boldsymbol ' +
    'displaystyle scriptstyle scriptscriptstyle centering'
  ).split(' '),
)

type Warn = (message: string) => void

function display(raw: string, warn: Warn): string {
  const s = raw.replace(/\\(?:[a-zA-Z@]+|[\s\S])|%[^\r\n]*(?:\r\n?|\n)?[ \t]*/g, (part) =>
    part[0] === '%' ? '' : part,
  )
  let out = ''
  for (let i = 0; i < s.length;) {
    const c = s[i++]
    if (c === '{' || c === '}' || c === '$') continue
    if (c !== '\\') {
      out += c === '~' ? ' ' : c
      continue
    }
    const end = controlEnd(s, i - 1)
    const name = s.slice(i, end)
    i = end
    if (!/^[a-zA-Z@]/.test(name)) {
      if ('\\ ,;:'.includes(name)) out += ' '
      else if (!'()[]!'.includes(name)) out += name
    } else if (symbols.has(name)) out += symbols.get(name)
    else if (styles.has(name)) i = skip(s, i)
    else if (['textcolor', 'color', 'colorbox', 'href', 'label'].includes(name)) {
      const arg = skip(s, optional(s, i)?.to ?? i)
      if (s[arg] === '{') i = group(s, arg, `argument for \\${name}`).to
    } else {
      warn(`\\${name} in a label is preserved but not typeset.`)
      if (s[skip(s, i)] !== '{') out += `\\${name}`
    }
  }
  return out.replace(/\s+/g, ' ').trim()
}

export function escapeTex(text: string): string {
  return text.replace(/[\\{}%$&#_^~]/g, (c) => {
    if (c === '\\') return '\\textbackslash{}'
    if (c === '^') return '\\textasciicircum{}'
    if (c === '~') return '\\textasciitilde{}'
    return `\\${c}`
  })
}

function integer(s: string, r: Span, what: string): number {
  const value = slice(s, unbrace(s, r))
  if (!/^[+-]?\d+$/.test(value) || !Number.isSafeInteger(Number(value))) {
    throw new Error(`${what} must be a whole number. Use numeric time slots, not dates or TeX expressions.`)
  }
  return Number(value)
}

function slot(chart: Chart, n: number, what: string): number {
  if (!Number.isSafeInteger(n) || n < chart.first || n > chart.last) {
    throw new Error(`${what} must be a whole-number slot from ${chart.first} to ${chart.last}.`)
  }
  return n
}

function interval(chart: Chart, start: number, end: number): void {
  slot(chart, start, 'Bar start')
  slot(chart, end, 'Bar end')
  if (start > end) throw new Error('A bar cannot end before it starts.')
}

function percentage(value: number): number {
  if (!Number.isFinite(value) || value < 0 || value > 100)
    throw new Error('Progress must be between 0 and 100.')
  return value
}

function documentParts(s: string) {
  let begin: Span | undefined, end: Span | undefined
  let figure = -1,
    owner = -1
  const captions: { at: number; figure: number }[] = []
  for (let i = s.indexOf('\\'); i !== -1; i = s.indexOf('\\', i)) {
    const from = i
    i = controlEnd(s, i)
    const name = s.slice(from + 1, i)
    if (name === 'caption') captions.push({ at: i, figure })
    if (name !== 'begin' && name !== 'end') continue
    if (s[skip(s, i)] !== '{') continue
    const env = group(s, i, 'environment name')
    const type = slice(s, inside(env)).trim()
    i = env.to
    if (type === 'figure' || type === 'figure*') figure = name === 'begin' ? from : -1
    if (type !== 'ganttchart') continue
    if (name === 'begin') {
      if (begin) throw new Error('Multiple ganttchart environments found. Open one chart at a time.')
      begin = { from, to: i }
      owner = figure
    } else {
      if (!begin || end) throw new Error('Unexpected \\end{ganttchart}. Check the chart boundaries.')
      end = { from, to: i }
    }
  }
  if (!begin) throw new Error('No ganttchart found. Include a \\begin{ganttchart} and \\end{ganttchart}.')
  if (!end) throw new Error('Missing \\end{ganttchart}.')
  const outside = captions.filter((c) => c.figure === owner && (c.at < begin.from || c.at > end.to))
  let pos = (outside.find((c) => c.at > end.to) ?? outside.at(-1))?.at
  if (pos === undefined) return { begin, end }
  if (s[pos] === '*') pos++
  const caption = group(s, optional(s, pos)?.to ?? pos, 'caption')
  return { begin, end, caption }
}

// A common pgfgantt convenience is \gantttitlelist{1,...,12}{1}. Expand literal
// lists and integer progressions only; never evaluate pgffor or other TeX code.
function titleList(s: string, arg: Span, room: number, warn: Warn): string[] {
  const values = fields(s, inside(arg)).map((r) => slice(s, r))
  const dots = values.indexOf('...')
  if (dots < 0) return values.map((value) => display(value, warn))
  if (
    (dots !== 1 && dots !== 2) ||
    dots !== values.length - 2 ||
    values.some((v) => v !== '...' && !/^[+-]?\d+$/.test(v))
  ) {
    warn('This title list is preserved but cannot be expanded without TeX.')
    return []
  }
  const start = Number(values[0]),
    stop = Number(values.at(-1))
  const step = dots === 2 ? Number(values[1]) - start : stop < start ? -1 : 1
  const count = Math.floor((stop - start) / step) + 1
  if (!Number.isSafeInteger(count) || count < 1 || count > room) {
    throw new Error('Title list has an invalid step, exceeds the chart, or is too large to expand.')
  }
  return Array.from({ length: count }, (_, i) => String(start + i * step))
}

export function parseTex(source: string): Chart {
  const text = mask(source)
  const { begin, end, caption } = documentParts(text)
  // An unfinished argument cannot consume a brace from an outer figure or resizebox.
  const s = text.slice(0, end.from)
  const opts = readOptions(s, begin.to)
  const firstArg = group(s, opts.after, 'the first chart slot')
  const lastArg = group(s, firstArg.to, 'the last chart slot')
  const first = integer(s, firstArg, 'First chart slot'),
    last = integer(s, lastArg, 'Last chart slot')
  const width = last - first + 1
  if (last < first) throw new Error('Invalid chart range. Check the first and last slots.')
  if (width > maxSlots) throw new Error('This chart is too large to preview. Use at most 10,000 time slots.')
  const warnings = new Set<string>()
  const warn = (message: string) => {
    warnings.add(message)
  }
  const chart: Chart = {
    source,
    first,
    last,
    headers: [],
    rows: [],
    rules: [],
    warnings: [],
    caption: caption ? display(slice(source, inside(caption)), warn) : '',
  }
  const sites: Sites = {
    source,
    text,
    options: opts,
    lastSlot: unbrace(s, lastArg),
    caption: caption && inside(caption),
    headerEnds: [],
    customTitles: false,
    bars: new Map(),
    rules: new Map(),
    rows: [],
    lastRow: lastArg,
    end: end.from,
    linked: false,
  }
  const today = option(opts, 'today')
  if (today && slice(s, today) !== 'none') chart.today = slot(chart, integer(s, today, 'Today'), 'Today')
  const todayLabel = option(opts, 'today label')
  if (todayLabel) {
    try {
      chart.todayLabel = display(slice(source, todayLabel), warn)
    } catch {
      warn('The custom today label is preserved in the source but not shown.')
    }
  }
  const marker = paint(s, opts, 'today rule')
  sites.todayDraw = marker.localDraw
  if (marker.draw) chart.todayColor = marker.draw
  if (marker.thickness) chart.todayThickness = marker.thickness
  if (marker.style) chart.todayStyle = marker.style
  const baseRule = paint(s, opts, 'vrule')
  const baseBar = paint(s, opts, 'bar')
  const defaultProgress = option(opts, 'progress')
  const unfinished =
    defaultProgress && slice(s, defaultProgress) === '0' ? paint(s, opts, 'bar incomplete') : undefined

  let bars: Bar[] = [],
    titles: Chart['headers'][number] = []
  let mixed = false,
    isHeader = false,
    titleWidth = 0,
    totalTitles = 0
  function finishRow(terminator?: Span) {
    if (isHeader) {
      chart.headers.push(titles)
      if (bars.length || chart.rows.length) sites.customTitles = true
      if (bars.length) warn('Titles and bars share a row. They are shown separately.')
    }
    if (bars.length || (terminator && !isHeader)) {
      chart.rows.push(bars)
      sites.rows.push({ terminator, mixed: mixed || isHeader })
    }
    if (terminator) sites.lastRow = terminator
    bars = []
    titles = []
    mixed = isHeader = false
    titleWidth = 0
  }

  for (let pos = lastArg.to; (pos = skip(s, pos)) < end.from;) {
    const from = pos
    if (s[pos] !== '\\') {
      warn('Unrecognized chart content is preserved in the source, not shown in the preview.')
      mixed = true
      if (s[pos] === '}') throw new Error('Unexpected closing brace in the chart.')
      pos = s[pos] === '{' ? group(s, pos, 'chart group').to : pos + 1
      continue
    }
    pos = controlEnd(s, from)
    const name = s.slice(from + 1, pos)
    if (name === '\\' || name === 'ganttnewline') {
      if (s[pos] === '*') pos++
      pos = optional(s, pos)?.to ?? pos
      finishRow({ from, to: pos })
      continue
    }
    const options = readOptions(s, pos)
    pos = options.after
    const linked = name.startsWith('ganttlink')
    if (linked) sites.linked = true
    if (linked || !['gantttitle', 'gantttitlelist', 'ganttbar', 'ganttvrule'].includes(name)) {
      warn(
        `\\${name} ${name === 'ganttlinkedbar' ? 'links are' : 'is'} preserved in the source but not shown.`,
      )
      mixed = true
      if (name.startsWith('gantttitle')) sites.customTitles = true
      if (name !== 'ganttlinkedbar') {
        // Opaque commands own their arguments. A nested bar or \\ is not top-level syntax.
        while (s[skip(s, pos)] === '{') pos = group(s, pos, `argument for \\${name}`).to
        continue
      }
    }
    const labelArg = group(s, pos, `the \\${name} label`)
    const valueArg = group(s, labelArg.to, `the \\${name} ${name.startsWith('gantttitle') ? 'span' : 'slot'}`)
    pos = valueArg.to
    const rawLabel = slice(source, inside(labelArg))
    if (name === 'gantttitle' || name === 'gantttitlelist') {
      isHeader = true
      const span = integer(s, valueArg, 'Title span')
      if (span < 1) throw new Error('Title span must be positive.')
      const labels =
        name === 'gantttitle'
          ? [display(rawLabel, warn)]
          : titleList(s, labelArg, Math.floor((width - titleWidth) / span), warn)
      titleWidth += span * labels.length
      totalTitles += labels.length
      if (totalTitles > 100_000)
        throw new Error('Too many titles to preview. Use at most 100,000 title cells across all rows.')
      if (titleWidth > width) throw new Error('A title row spans more slots than the chart.')
      for (const label of labels) titles.push({ label, span })
      if (!labels.length) sites.customTitles = true
      sites.headerEnds[chart.headers.length] = {
        from,
        to: pos,
        width: name === 'gantttitle' ? unbrace(s, valueArg) : undefined,
      }
      sites.lastRow = { from, to: pos }
    } else if (name === 'ganttvrule') {
      const rule: Rule = {
        rawLabel,
        label: display(rawLabel, warn),
        slot: slot(chart, integer(s, valueArg, 'Rule slot'), 'Rule slot'),
      }
      const line = paint(s, options, 'vrule', baseRule)
      if (line.draw) rule.color = line.draw
      if (line.thickness) rule.thickness = line.thickness
      if (line.style) rule.style = line.style
      chart.rules.push(rule)
      sites.rules.set(rule, {
        from,
        to: pos,
        options,
        draw: line.localDraw,
        label: inside(labelArg),
        slot: unbrace(s, valueArg),
      })
    } else {
      const endArg = group(s, pos, 'the bar end slot')
      pos = endArg.to
      const start = integer(s, valueArg, 'Bar start'),
        finish = integer(s, endArg, 'Bar end')
      interval(chart, start, finish)
      const label = display(rawLabel, warn)
      const progress = option(options, 'progress')
      const value = progress && slice(s, progress)
      const hasProgress = value !== undefined && value !== 'none'
      // An unnamed, full-width activity is not necessarily a divider. Only
      // stretch explicit borderless bands when extending the calendar.
      const band =
        !rawLabel.trim() && start === first && finish === last && !hasProgress
          ? paint(s, options, 'bar', {})
          : undefined
      const separator = band?.draw === 'none' && !!band.fill
      const bar: Bar = { label, rawLabel, start, end: finish, separator }
      // An inherited zero selects the unfinished fill, not a recorded percentage.
      const { fill } =
        !progress && unfinished?.fill && !separator
          ? paint(s, options, 'bar incomplete', unfinished)
          : paint(s, options, 'bar', baseBar)
      if (fill) bar.fill = fill
      if (hasProgress) {
        if (/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(value)) bar.progress = percentage(Number(value))
        else warn('Non-numeric progress is kept in the source but not shown.')
      }
      bars.push(bar)
      const site = {
        from,
        to: pos,
        options,
        fill: band?.localFill,
        label: inside(labelArg),
        start: unbrace(s, valueArg),
        end: unbrace(s, endArg),
        row: chart.rows.length,
      }
      sites.bars.set(bar, site)
      sites.lastRow = site
    }
  }
  finishRow()
  chart.warnings = Array.from(warnings)
  locations.set(chart, sites)
  return chart
}

function sitesFor(chart: Chart): Sites {
  const sites = locations.get(chart)
  if (!sites || chart.source !== sites.source)
    throw new Error('Source changed. Parse the chart again before editing.')
  return sites
}

function barSite(sites: Sites, bar: Bar): BarSite {
  const info = sites.bars.get(bar)
  if (!info) throw new Error('This bar does not belong to the current chart.')
  return info
}

// Group reconciliation after a raw-source edit must distinguish visually
// identical bars. Prefer the author's pgfgantt name over the displayed title.
export function rowIdentity(chart: Chart, row: Bar[]) {
  const sites = sitesFor(chart)
  return JSON.stringify(
    row.map((bar) => {
      const site = barSite(sites, bar)
      const name = option(site.options, 'name')
      return name ? ['name', slice(sites.text, name)] : ['bar', slice(sites.text, site)]
    }),
  )
}

function ruleSite(sites: Sites, rule: Rule): RuleSite {
  const info = sites.rules.get(rule)
  if (!info) throw new Error('This rule does not belong to the current chart.')
  return info
}

type Patch = Span & { text: string; transferred?: Span }
const insert = (at: number, text: string): Patch => ({ from: at, to: at, text })
const remove = (r: Span): Patch => ({ from: r.from, to: r.to, text: '' })

function apply(sites: Sites, edits: Patch[]): string {
  const source = sites.source
  let cursor = 0,
    out = ''
  for (const { from, to, text, transferred } of edits.sort((a, b) => a.from - b.from)) {
    if (from < cursor) throw new Error('Overlapping source edits. Edit this chart in source mode instead.')
    out += source.slice(cursor, from) + text
    // Deleting a multi-line command must not discard its embedded comment lines.
    const old = source.slice(from, to)
    if (old.includes('%')) {
      for (const token of old.matchAll(controlsAndComments)) {
        if (token[0][0] !== '%') continue
        if (transferred && from + token.index >= transferred.from && from + token.index < transferred.to)
          continue
        const eol = old.slice(token.index + token[0].length).match(/^(?:\r\n?|\n)/)?.[0] ?? ''
        out += token[0] + eol
      }
    }
    cursor = to
  }
  return out + source.slice(cursor)
}

function patchOption(sites: Sites, opts: Options, key: string, value: number | null): Patch[] {
  const { brackets, fields, after } = opts
  const current = option(opts, key)
  if (value !== null) {
    if (current) {
      const field = fields.findLast((f) => f.key === key)!.field
      const prefix = slice(sites.text, field).includes('=') ? '' : '='
      return [{ ...current, text: prefix + value }]
    }
    if (!brackets) return [insert(after, `[${key}=${value}]`)]
    const first = fields[0].field.from
    return [insert(first, `${key}=${value}${fields.some((f) => f.key) ? ', ' : ''}`)]
  }
  if (!current || !brackets) return []
  if (!fields.some((f) => f.key && f.key !== key)) return [remove(brackets)]
  const edits: Patch[] = []
  // Retain other keys, their layout and any comments separating the entries.
  for (let i = 0; i < fields.length; i++) {
    const { field, key: name } = fields[i]
    if (name !== key) continue
    edits.push(remove(field))
    const next = skip(sites.text, field.to)
    if (sites.text[next] === ',') edits.push(remove({ from: next, to: next + 1 }))
    else {
      let prev = field.from - 1
      while (/\s/.test(sites.text[prev])) prev--
      if (sites.text[prev] === ',' && fields[i - 1]?.key !== key)
        edits.push(remove({ from: prev, to: prev + 1 }))
    }
  }
  return edits
}

function checkOverlap(row: Bar[], start: number, end: number, editing?: Bar) {
  if (row.some((b) => b !== editing && start <= b.end && end >= b.start))
    throw Error('That interval overlaps an existing one. Choose free slots or add a separate activity.')
}

export function updateBar(
  chart: Chart,
  bar: Bar,
  change: {
    start?: number
    end?: number
    label?: string
    progress?: number | null
  },
): string {
  const sites = sitesFor(chart),
    site = barSite(sites, bar)
  const start = change.start ?? bar.start,
    end = change.end ?? bar.end
  interval(chart, start, end)
  if (start !== bar.start || end !== bar.end) checkOverlap(chart.rows[site.row], start, end, bar)
  const edits: Patch[] = []
  if (change.start !== undefined && change.start !== bar.start)
    edits.push({ ...site.start, text: String(change.start) })
  if (change.end !== undefined && change.end !== bar.end)
    edits.push({ ...site.end, text: String(change.end) })
  if (change.label !== undefined && change.label !== bar.label)
    edits.push({ ...site.label, text: escapeTex(change.label) })
  if (change.progress !== undefined && change.progress !== bar.progress) {
    if (change.progress !== null) percentage(change.progress)
    edits.push(...patchOption(sites, site.options, 'progress', change.progress))
  }
  return apply(sites, edits)
}

// Element numbers and implicit predecessors can change even when editing a different row.
function structuralSites(chart: Chart): Sites {
  const sites = sitesFor(chart)
  if (sites.linked)
    throw new Error(
      'This chart uses links. Add, remove or reorder bars in LaTeX so you can update the link targets.',
    )
  return sites
}

export function labelContinuation(chart: Chart, bar: Bar): Bar | undefined {
  const row = chart.rows[barSite(sitesFor(chart), bar).row]
  if (!bar.label || row.some((b) => b !== bar && b.label)) return
  return row.find((b) => b !== bar && !b.rawLabel.trim() && !b.separator)
}

export function removeBar(chart: Chart, bar: Bar, keepRowLabel = false): string {
  const sites = structuralSites(chart),
    site = barSite(sites, bar)
  const { terminator, mixed } = sites.rows[site.row]
  const edits = [remove(site)]
  const next = keepRowLabel && labelContinuation(chart, bar)
  if (next) {
    const label = barSite(sites, next).label
    edits[0].transferred = site.label
    edits.push({ ...label, text: bar.rawLabel })
  }
  if (chart.rows[site.row].length === 1 && terminator && !mixed) edits.push(remove(terminator))
  return apply(sites, edits)
}

function lineStart(source: string, at: number): number {
  return 1 + Math.max(source.lastIndexOf('\n', at - 1), source.lastIndexOf('\r', at - 1))
}

function indentAt(source: string, at: number): string {
  return source.slice(lineStart(source, at), at).match(/^[ \t]*/)![0]
}

export function canExtendHeaders(chart: Chart) {
  return chart.headers.length > 0 && !sitesFor(chart).customTitles
}

// Keep all existing commands in place. A title list shares a single width
// across multiple cells, so never grow its final cell by editing that width.
export function appendChartSlots(
  chart: Chart,
  last: number,
  additions: Chart['headers'],
  caption: { previous: string; next: string },
): string {
  const sites = sitesFor(chart)
  const { source, lastSlot } = sites
  if (!Number.isSafeInteger(last) || last <= chart.last || last - chart.first + 1 > maxSlots)
    throw Error('Choose a later end within the 10,000 time slots supported per plan.')
  if (!canExtendHeaders(chart) || additions.length !== chart.headers.length)
    throw Error('Extend these custom headers in LaTeX instead.')
  const edits: Patch[] = [{ ...lastSlot, text: String(last) }]
  const eol = source.match(/\r\n?|\n/)?.[0] ?? '\n'
  for (const [i, cells] of additions.entries()) {
    if (cells.reduce((total, cell) => total + cell.span, 0) !== last - chart.last)
      throw Error('The added titles must span the new slots.')
    const site = sites.headerEnds[i]
    const existing = chart.headers[i].at(-1)!
    let rest = cells
    if (site.width && existing.label === cells[0].label) {
      edits.push({ ...site.width, text: String(existing.span + cells[0].span) })
      rest = cells.slice(1)
    }
    if (!rest.length) continue
    const indent = indentAt(source, site.from)
    const lines = rest
      .map(({ label, span }) => `${indent}\\gantttitle{${escapeTex(label)}}{${span}}`)
      .join(eol)
    const comment = source.slice(site.to).match(/^[ \t]*%[^\r\n]*(?:\r\n?|\n)/)?.[0]
    edits.push(comment ? insert(site.to + comment.length, lines + eol) : insert(site.to, eol + lines))
  }
  // A divider is structural, not a dated activity. Keep it a full-width divider.
  for (const row of chart.rows) {
    if (row.length === 1 && row[0].separator && !row[0].rawLabel.trim())
      edits.push({ ...barSite(sites, row[0]).end, text: String(last) })
  }
  if (sites.caption && slice(source, sites.caption) === caption.previous)
    edits.push({ ...sites.caption, text: escapeTex(caption.next) })
  return apply(sites, edits)
}

function appendRow(chart: Chart, command: string): string {
  const sites = structuralSites(chart)
  const { source, text, lastRow } = sites
  const eol = source.match(/\r\n?|\n/)?.[0] ?? '\n'
  const terminated = text.startsWith('\\\\', lastRow.from) || text.startsWith('\\ganttnewline', lastRow.from)
  const needBreak = !terminated && (chart.rows.length > 0 || chart.headers.length > 0)
  const edits = needBreak ? [insert(lastRow.to, ' \\\\')] : []
  const indent = indentAt(source, lastRow.from)
  const row = indent + command + (terminated ? ' \\\\' : '')
  // Leave any end-of-line comment on the old row. Insert before trailing links/rules.
  const rest = text.slice(lastRow.to).match(/^[ \t]*(?:\r\n?|\n)/)?.[0]
  if (rest) edits.push(insert(lastRow.to + rest.length, row + eol))
  else edits.push(insert(lastRow.to, eol + row + eol + indent))
  return apply(sites, edits)
}

export function duplicateBar(chart: Chart, bar: Bar): string {
  const row = chart.rows[barSite(sitesFor(chart), bar).row]
  if (bar.separator) throw Error('Choose an activity to duplicate, not a divider.')
  // Use the full row for an unnamed continuation, even when the named bar is off screen.
  // Rebuild from editable values so TeX identifiers and references stay unique.
  const label = bar.label || row.find((b) => !b.separator && b.label)?.label || ''
  return addBar(chart, label, bar.start, bar.end, undefined, bar.progress)
}

export function addBar(
  chart: Chart,
  label: string,
  start: number,
  end: number,
  sameRowAs?: Bar,
  progress?: number,
): string {
  interval(chart, start, end)
  const options = progress === undefined ? '' : `[progress=${percentage(progress)}]`
  const command = `\\ganttbar${options}{${escapeTex(label)}}{${start}}{${end}}`
  if (!sameRowAs) return appendRow(chart, command)
  const sites = structuralSites(chart),
    row = barSite(sites, sameRowAs).row
  checkOverlap(chart.rows[row], start, end)
  const last = barSite(sites, chart.rows[row].at(-1)!)
  return apply(sites, [insert(last.to, ' ' + command)])
}

function separatorFill(color: string) {
  if (!separatorColors.includes(color)) throw Error('Choose a supported divider color.')
  return color
}

export function addSeparator(chart: Chart, color = defaultSeparatorColor): string {
  return appendRow(
    chart,
    `\\ganttbar[progress=none,bar height=0.05,bar top shift=0.475,bar/.append style={fill=${separatorFill(color)},draw=none}]{}{${chart.first}}{${chart.last}}`,
  )
}

export function updateSeparator(chart: Chart, bar: Bar, color: string): string {
  const sites = sitesFor(chart)
  const { fill } = barSite(sites, bar)
  if (!bar.separator || !fill) throw Error('Choose a divider to change its color.')
  if (color === bar.fill) return chart.source
  return apply(sites, [{ ...fill, text: separatorFill(color) }])
}

type LineStyle = 'vrule' | 'today rule'
function lineStyle(name: LineStyle, color: string) {
  if (!milestoneColors.includes(color)) throw Error('Choose a supported line color.')
  return `${name}/.append style={draw=${color}}`
}

function lineColorEdit(name: LineStyle, options: Options, draw: Span | undefined, color: string): Patch {
  const style = lineStyle(name, color)
  if (draw) return { ...draw, text: color }
  if (!options.brackets) return insert(options.after, `[${style}]`)
  // Override inherited or opaque ink without replacing an author's macro,
  // dash pattern, width or other options.
  const last = options.fields.at(-1)!
  return insert(last.field.to, (last.key ? ', ' : '') + style)
}

export function updateRule(
  chart: Chart,
  rule: Rule,
  change: { label?: string; slot?: number; color?: string },
): string {
  const sites = sitesFor(chart),
    site = ruleSite(sites, rule)
  const edits: Patch[] = []
  if (change.slot !== undefined && change.slot !== rule.slot) {
    edits.push({ ...site.slot, text: String(slot(chart, change.slot, 'Rule slot')) })
  }
  if (change.label !== undefined && change.label !== rule.label)
    edits.push({ ...site.label, text: escapeTex(change.label) })
  if (change.color !== undefined && change.color !== rule.color)
    edits.push(lineColorEdit('vrule', site.options, site.draw, change.color))
  return apply(sites, edits)
}

export function addRule(chart: Chart, label: string, value: number, color?: string): string {
  const sites = sitesFor(chart),
    { source, end } = sites
  const options = color === undefined ? '' : `[${lineStyle('vrule', color)}]`
  const command = `\\ganttvrule${options}{${escapeTex(label)}}{${slot(chart, value, 'Rule slot')}}`
  const eol = source.match(/\r\n?|\n/)?.[0] ?? '\n'
  const at = lineStart(source, end)
  const indent = indentAt(source, end)
  return apply(sites, [
    source.slice(at, end).trim()
      ? insert(end, eol + indent + command + eol + indent)
      : insert(at, indent + command + eol),
  ])
}

export function removeRule(chart: Chart, rule: Rule): string {
  const sites = sitesFor(chart)
  return apply(sites, [remove(ruleSite(sites, rule))])
}

// When the date is off-axis, explicitly authoring today=none is still a
// change from an absent key, even though neither currently draws a line.
export function todaySetting(chart: Chart) {
  return chart.today ?? (option(sitesFor(chart).options, 'today') ? 'none' : undefined)
}

// Only follow the rule's ink in a simple, matching font declaration. Leave
// independent colors, macros, nested formatting and the actual label intact.
function todayFontInk(sites: Sites, previous?: string): Span | undefined {
  const font = option(sites.options, 'today label font')
  if (!font || !previous) return
  const text = slice(sites.text, font)
  const ink = /\\color\s*\{\s*([a-zA-Z]+)\s*\}/.exec(text)
  if (!ink || ink[1] !== previous) return
  const switches =
    /\\(?:tiny|scriptsize|footnotesize|small|normalsize|large|Large|LARGE|huge|Huge|bfseries|mdseries|itshape|slshape|scshape|upshape|normalfont|rmfamily|sffamily|ttfamily)\b/g
  if (text.replace(ink[0], '').replace(switches, '').trim()) return
  const from = font.from + ink.index + ink[0].lastIndexOf(previous)
  return { from, to: from + previous.length }
}

export function setToday(chart: Chart, value: number | null, color?: string): string {
  const sites = sitesFor(chart)
  const sameSlot = value === null ? chart.today === undefined : slot(chart, value, 'Today') === chart.today
  const source = sameSlot ? chart.source : apply(sites, patchOption(sites, sites.options, 'today', value))
  if (color === undefined || color === chart.todayColor) return source

  // Adding/removing the slot can create or remove the whole option list.
  const target = sameSlot ? sites : sitesFor(parseTex(source))
  const edits = [lineColorEdit('today rule', target.options, target.todayDraw, color)]
  const label = todayFontInk(target, chart.todayColor)
  if (label) edits.push({ ...label, text: color })
  return apply(target, edits)
}

export function moveRow(chart: Chart, row: number, direction: -1 | 1): string {
  const target = row + direction
  if (Math.abs(direction) !== 1 || !chart.rows[row] || !chart.rows[target]) {
    throw new Error('Choose an adjacent row inside this chart.')
  }
  return swapRows(chart, row, target)
}

export function swapRows(chart: Chart, row: number, target: number): string {
  const sites = structuralSites(chart)
  const inBounds = (index: number) => Number.isInteger(index) && index >= 0 && index < chart.rows.length
  if (!inBounds(row) || !inBounds(target) || row === target) {
    throw new Error('Choose two different rows inside this chart.')
  }
  function block(index: number): Span {
    const bars = chart.rows[index]
    if (!bars.length || sites.rows[index].mixed)
      throw new Error('Only task rows without extra commands can be moved.')
    const range = { from: barSite(sites, bars[0]).from, to: barSite(sites, bars.at(-1)!).to }
    if (slice(sites.text, range) !== slice(sites.source, range)) {
      throw new Error('A comment inside these bars would move. Reorder them in the source instead.')
    }
    for (let i = 1; i < bars.length; i++) {
      if (sites.text.slice(barSite(sites, bars[i - 1]).to, barSite(sites, bars[i]).from).trim()) {
        throw new Error('Cannot safely move commands between intervals. Reorder them in the source instead.')
      }
    }
    return range
  }
  const a = block(row),
    b = block(target)
  return apply(sites, [
    { ...a, text: slice(sites.source, b) },
    { ...b, text: slice(sites.source, a) },
  ])
}
