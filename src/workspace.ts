import { z } from 'zod'
import { iso, monthOf, monthLabel, planningDate, validDay } from './calendar.ts'
import { layers, liveSource, template, titles, type Layer } from './horizons.ts'
import { groupColors, isCustomColor, type GroupColor } from './groupColors.ts'
import { defaultReviews } from './reviews.ts'
import { parseTex } from './tex.ts'

export const uid = () => crypto.randomUUID()
export const quadrants = ['both', 'important', 'urgent', 'neither'] as const
export type Quadrant = (typeof quadrants)[number]
export const matrixLabels = {
  both: 'Important & urgent',
  important: 'Important, not urgent',
  urgent: 'Urgent, not important',
  neither: 'Neither urgent nor important',
}
export const isMatrix = (place: string): place is Quadrant => quadrants.some((q) => q === place)
const date = z.string().refine(validDay, 'Use a real calendar date')
const name = z.string().refine((s) => !!s.trim(), 'A name is required')
const id = z.string().regex(/^[a-zA-Z0-9_-]+$/)
const source = z.string().refine((s) => {
  try {
    parseTex(s)
    return true
  } catch {
    return false
  }
}, 'The saved timeline is not a readable pgfgantt chart')
export const validHours = (s: string) => s === '' || (/^\d+(?:\.\d*)?$/.test(s) && Number(s) <= 24)
const focus = z.string().refine(validHours, 'Use 0 to 24 hours')
export const kinds = ['task', 'toggle', 'heading', 'note'] as const
export type Kind = (typeof kinds)[number]
// Earlier backups have one-level steps with only id, title and done.
// Both their identities and the dated parent are retained on import.
export interface Block {
  id: string
  title: string
  done: boolean
  kind: Kind
  note: string
  steps: Block[]
  folded?: boolean
  meal?: 'lunch' | 'dinner'
  hours?: string
  parallel?: boolean
  moved?: boolean
  copiedFrom?: string
}
export const actionable = (item: Block) => item.kind === 'task' || item.kind === 'toggle'
const flag: z.ZodType<boolean> = z.literal(true)
const blockFields = {
  id,
  title: name,
  done: z.boolean(),
  kind: z.enum(kinds),
  note: z.string(),
  folded: z.boolean().optional(),
  meal: z.enum(['lunch', 'dinner']).optional(),
  hours: focus.optional(),
  parallel: flag.optional(),
  moved: flag.optional(),
  copiedFrom: id.optional(),
  steps: z.array(z.lazy((): z.ZodType<Block> => block)),
}
const validEntry = (item: Block) => !item.parallel || (actionable(item) && !item.hours)
const entryError = 'Parallel is only valid on a task without numeric hours'
function noDayFlags(root: Block) {
  for (const item of allBlocks([root])) if (item.parallel || item.moved) return false
  return true
}
const block: z.ZodType<Block> = z.strictObject(blockFields).refine(validEntry, entryError)
const task = z
  .strictObject({ ...blockFields, place: z.union([date, z.enum(quadrants)]) })
  .refine(validEntry, entryError)
  .refine((t) => !isMatrix(t.place) || noDayFlags(t), 'Parallel and moved records require a dated task')
const earlierTask = task.refine(noDayFlags, 'Parallel and moved records require workspace version 4')
const validColor = (value: unknown): value is GroupColor =>
  typeof value === 'string' && (isCustomColor(value) || groupColors.some((color) => color === value))
const group = z.strictObject({
  id,
  name,
  rows: z.array(z.int().nonnegative()),
  color: z.custom<GroupColor>(validColor, 'Invalid group color').optional(),
  folded: z.boolean().optional(),
})
export type PlanGroup = z.infer<typeof group>
const viewport = z.strictObject({
  start: z.int().nonnegative(),
  end: z.int().nonnegative(),
  zoom: z.int().min(25).max(400),
})
const chartFields = {
  id,
  layer: z.enum(layers),
  name,
  source,
  groups: z.array(group).optional(),
  calendarMonth: z
    .string()
    .refine((m) => validDay(m + '-01'))
    .optional(),
}
const plan = z.strictObject({
  ...chartFields,
  draft: z.string().optional(),
  followToday: z.boolean().optional(),
  managed: z.boolean().optional(),
  viewport: viewport.optional(),
})
const snapshot = z.strictObject({
  ...chartFields,
  planId: id,
  date,
  stamp: z.iso.datetime(),
  note: z.string(),
})
const review = z.strictObject({
  id,
  layer: z.enum([...layers, 'daily']),
  date,
  note: z.string(),
  time: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
    .optional(),
  repetition: z
    .strictObject({
      cadence: z.enum(['daily', 'twiceMonthly', 'monthly', 'quarterly', 'sixMonths']),
      anchor: date,
    })
    .optional(),
})
export const noteColors = ['blue', 'green', 'amber', 'red', 'violet'] as const
const noteColor = z.enum(noteColors).optional()
const daySnapshot = z
  .strictObject({
    id,
    date,
    stamp: z.iso.datetime(),
    tasks: z.array(task),
    note: z.string(),
    noteColor,
    focus,
  })
  .refine((s) => s.tasks.every((t) => t.place === s.date), 'A daily snapshot may contain only its own day')
export type DaySnapshot = z.infer<typeof daySnapshot>
export function* allBlocks(items: Block[]): Generator<Block> {
  for (const b of items) {
    yield b
    yield* allBlocks(b.steps)
  }
}
// Only v1 child records omitted kind, note and steps. A missing field in
// any other block signals a damaged workspace, not an empty subtree.
const legacyStep = z
  .strictObject({ id, title: name, done: z.boolean() })
  .transform((step): Block => ({ ...step, kind: 'task', note: '', steps: [] }))
const legacyTask: z.ZodType<Task> = z.strictObject({
  id,
  title: name,
  done: z.boolean(),
  note: z.string(),
  place: task.shape.place,
  kind: z.enum(['task', 'heading']),
  steps: z.array(legacyStep),
})
const common = {
  welcome: z.boolean(),
  chartTheme: z.enum(['light', 'dark']).optional(),
  days: z.record(date, z.strictObject({ focus, note: z.string(), noteColor })),
  plans: z.array(plan),
  snapshots: z.array(snapshot),
  reviews: z.array(review),
}
const themed = { ...common, theme: z.enum(['light', 'dark']) }
const schema = z
  .discriminatedUnion('version', [
    z.strictObject({ ...common, version: z.literal(1), tasks: z.array(legacyTask) }),
    z.strictObject({ ...common, version: z.literal(2), tasks: z.array(earlierTask) }),
    z.strictObject({
      ...themed,
      version: z.literal(3),
      tasks: z.array(earlierTask),
      daySnapshots: z.array(daySnapshot.refine((s) => s.tasks.every(noDayFlags))),
    }),
    z.strictObject({
      ...themed,
      version: z.literal([4, 5]),
      tasks: z.array(task),
      daySnapshots: z.array(daySnapshot),
    }),
  ])
  .transform((data) => {
    if (data.version === 4 || data.version === 5) return data
    // Migrate only the editable outline. Frozen daily reviews keep their original entries.
    for (const item of allBlocks(data.tasks)) if (item.steps.length) preserveParentEntry(item)
    return data.version === 3
      ? { ...data, version: 4 as const }
      : { ...data, version: 4 as const, theme: 'light' as const, daySnapshots: [] as DaySnapshot[] }
  })
  .superRefine((data, ctx) => {
    for (const item of allBlocks(data.tasks)) {
      if (actionable(item) && item.steps.length && (item.hours || item.parallel))
        ctx.addIssue({ code: 'custom', message: 'Only tasks without subtasks can have time entries' })
    }
    const ids = new Set<string>()
    for (const p of [...data.plans, ...data.snapshots]) {
      if (!p.groups?.length) continue
      if (data.version !== 5 && p.groups.some((g) => g.color && isCustomColor(g.color)))
        ctx.addIssue({ code: 'custom', message: 'Custom group colors require workspace version 5' })
      let count: number
      try {
        count = parseTex(p.source).rows.length
      } catch {
        continue
      }
      const rows = p.groups.flatMap((g) => g.rows)
      if (
        new Set(p.groups.map((g) => g.id)).size !== p.groups.length ||
        new Set(rows).size !== rows.length ||
        rows.some((i) => i >= count)
      )
        ctx.addIssue({ code: 'custom', message: 'Invalid group or activity reference' })
    }
    for (const item of [
      ...data.plans,
      ...data.snapshots,
      ...data.daySnapshots,
      ...data.reviews,
      ...allBlocks(data.tasks),
    ]) {
      if (ids.has(item.id)) ctx.addIssue({ code: 'custom', message: 'Duplicate ID in workspace' })
      ids.add(item.id)
    }
    if (!layers.every((layer) => data.plans.some((p) => p.layer === layer)))
      ctx.addIssue({ code: 'custom', message: 'A planning layer is missing' })
  })
export type Workspace = z.infer<typeof schema>
export type Task = z.infer<typeof task>
export type Plan = z.infer<typeof plan>
export type Snapshot = z.infer<typeof snapshot>
export type Review = z.infer<typeof review>
export type Page = Layer | 'daily'

// Only committed chart data can opt in. Keep the format even when undo or a
// restored backup removes the last custom color. Never promote untrusted imports.
export function workspaceVersion(data: Workspace, previousVersion?: number): 4 | 5 {
  if (data.version !== 4 && data.version !== 5) throw Error('Unsupported workspace version.')
  let version = previousVersion === 5 ? 5 : data.version
  for (const chart of [...data.plans, ...data.snapshots]) {
    for (const { color } of chart.groups ?? []) {
      if (color === undefined) continue
      if (!validColor(color)) throw Error('Invalid group color.')
      if (isCustomColor(color)) version = 5
    }
  }
  return version
}

export function decode(raw: string): Workspace {
  let json
  try {
    json = JSON.parse(raw)
  } catch {
    throw Error('Not a valid JSON backup.')
  }
  const result = schema.safeParse(json)
  if (!result.success) {
    const issue = result.error.issues[0]
    throw Error(
      `Not a compatible planning backup. Check ${issue.path.join('.') || 'the file format'}: ${issue.message}`,
    )
  }
  return result.data
}
export function makeBlock(title: string, kind: Kind = 'task'): Block {
  return { id: uid(), kind, title: title.trim(), done: false, note: '', steps: [] }
}
// Call before adding the first step, or when upgrading a parent with its own time log.
export function preserveParentEntry(item: Block, title = item.title) {
  if (!actionable(item) || (!item.parallel && (!item.hours || !validHours(item.hours)))) return
  const entry = makeBlock(title)
  entry.done = true
  if (item.parallel) entry.parallel = true
  else entry.hours = item.hours
  item.steps.unshift(entry)
  delete item.hours
  delete item.parallel
}
export function makeTask(place: string, title: string, kind: Kind = 'task'): Task {
  return { ...makeBlock(title, kind), place }
}
export function makePlan(layer: Layer, name: string, source: string): Plan {
  return { id: uid(), layer, name: name.trim(), source, managed: false }
}
export function workingSource(p: Plan, today = iso()) {
  return p.followToday ? liveSource(p.layer, p.source, today, p.calendarMonth) : p.source
}
export function snapshotOf(p: Plan, note: string, date = planningDate(), today = iso()): Snapshot {
  return {
    id: uid(),
    planId: p.id,
    layer: p.layer,
    name: p.name,
    source: workingSource(p, today),
    ...(p.groups ? { groups: structuredClone(p.groups) } : {}),
    ...(p.calendarMonth ? { calendarMonth: p.calendarMonth } : {}),
    date,
    stamp: new Date().toISOString(),
    note: note.trim(),
  }
}
export function calendarPlan(layer: Layer, start: string, today: string): Plan {
  const name = layer === 'monthly' ? monthLabel(start) : titles[layer]
  const span = layer === 'vision' ? 60 : layer === 'projects' ? 24 : 0
  return {
    ...makePlan(layer, name, template(layer, start, span, today)),
    managed: true,
    followToday: true,
    // Fit the initial view to three years of vision or one year of projects.
    // Keep the full five- and two-year sources for editing and snapshots.
    ...(layer === 'monthly'
      ? { calendarMonth: start }
      : { viewport: { start: 0, end: span - (layer === 'vision' ? 36 : 12), zoom: 100 } }),
  }
}
export function blank(today = iso()): Workspace {
  const now = planningDate(today)
  const year = `${now.slice(0, 4)}-01`
  return {
    version: 4,
    welcome: true,
    theme: 'light',
    tasks: [],
    days: {},
    daySnapshots: [],
    snapshots: [],
    reviews: defaultReviews(now),
    plans: [
      calendarPlan('vision', year, today),
      calendarPlan('projects', year, today),
      calendarPlan('monthly', monthOf(now), today),
    ],
  }
}
export function recordedDays(w: Workspace) {
  return [
    ...new Set([
      ...Object.keys(w.days).filter((k) => w.days[k].focus !== '' || w.days[k].note.trim()),
      ...w.tasks.filter((t) => validDay(t.place)).map((t) => t.place),
    ]),
  ]
    .sort()
    .reverse()
}
export function journalDay(w: Workspace, date: string) {
  return (w.days[date] ??= { focus: '', note: '' })
}
export function sanitizedFilename(value: string) {
  return (
    value
      .replace(/[\\/:*?"<>|\x00-\x1f]/g, '-')
      .trim()
      .slice(0, 95) || 'Plan'
  )
}
