// Office only: the office home's widget layout, one row per person in home_layouts (row-level security: own row only).
// A saved entry is "<widget id>:<size>"; unknown ids, sizes a widget doesn't allow, and repeats are dropped when read.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/database.types'

export type WidgetSize = 's' | 'm' | 'l' | 'f'
export type WidgetId = 'actions' | 'problems' | 'todo' | 'risk' | 'onsite' | 'backlog' | 'week' | 'labor' | 'schedule' | 'hours' | 'money' | 'margins'
export interface Widget { id: WidgetId; size: WidgetSize }

export const SIZE_LABELS: Record<WidgetSize, string> = { s: 'Small', m: 'Medium', l: 'Large', f: 'Full width' }
const ALL: WidgetSize[] = ['s', 'm', 'l', 'f']

export const WIDGETS: Record<WidgetId, { title: string; sizes: WidgetSize[]; size: WidgetSize }> = {
  actions: { title: 'My action items', sizes: ALL, size: 'f' },
  problems: { title: 'Today’s problems', sizes: ALL, size: 'l' },
  todo: { title: 'Waiting on you', sizes: ALL, size: 's' },
  risk: { title: 'Jobs at risk', sizes: ALL, size: 'l' },
  onsite: { title: 'Crews on site', sizes: ALL, size: 's' },
  backlog: { title: 'Backlog by job', sizes: ALL, size: 's' },
  schedule: { title: 'Team schedule', sizes: ['m', 'l', 'f'], size: 'f' }, // a week grid needs at least two columns
  labor: { title: 'Labor: bid vs actual', sizes: ALL, size: 'l' },
  hours: { title: 'Hours by tech', sizes: ALL, size: 'm' },
  money: { title: 'Money summary', sizes: ALL, size: 'm' },
  margins: { title: 'Margins', sizes: ALL, size: 'm' },
  week: { title: 'This week', sizes: ALL, size: 'm' },
}

// The Studio mockup's order: wide-left / narrow-right pairs (problems | waiting, at risk | crews), then the figures.
// A saved layout keeps its own order until Reset to default.
export const DEFAULT_LAYOUT: Widget[] = [
  { id: 'actions', size: 'f' },
  { id: 'problems', size: 'l' }, { id: 'todo', size: 's' }, { id: 'risk', size: 'l' }, { id: 'onsite', size: 's' },
  { id: 'labor', size: 'l' }, { id: 'backlog', size: 's' }, { id: 'hours', size: 'm' }, { id: 'money', size: 'm' },
  { id: 'margins', size: 'm' }, { id: 'week', size: 'm' }, { id: 'schedule', size: 'f' },
]

const isId = (id: string): id is WidgetId => Object.hasOwn(WIDGETS, id)

// Every layout saved from now on carries this entry (it fits the table's "<word>:<word>" check). A row saved before
// it gets the Studio widgets added once, at their default places; after its next save, removing them sticks.
const STUDIO_MARK = 'studio:v'
const STUDIO_WIDGETS: WidgetId[] = ['problems', 'risk', 'backlog']
// Same idea for My action items (meeting reports): a row saved before it gets it once, at the top.
const ACTIONS_MARK = 'actions:v'

// null (no saved row) is the default layout; a saved row keeps only what this app knows.
export function parseLayout(saved: readonly string[] | null): Widget[] {
  if (!saved) return DEFAULT_LAYOUT
  const out: Widget[] = []
  for (const entry of saved) {
    if (typeof entry !== 'string') continue
    const [id, size, extra] = entry.split(':')
    if (extra !== undefined || !isId(id) || out.some((w) => w.id === id) || !WIDGETS[id].sizes.includes(size as WidgetSize)) continue
    out.push({ id, size: size as WidgetSize })
  }
  if (!saved.includes(STUDIO_MARK)) {
    // their places in the layout they were designed for, before My action items took the top
    DEFAULT_LAYOUT.filter((w) => w.id !== 'actions').forEach((w, i) => {
      if (STUDIO_WIDGETS.includes(w.id) && !out.some((o) => o.id === w.id)) out.splice(Math.min(i, out.length), 0, w)
    })
  }
  if (!saved.includes(ACTIONS_MARK) && !out.some((o) => o.id === 'actions')) out.unshift({ id: 'actions', size: WIDGETS.actions.size })
  return out
}

export const serializeLayout = (layout: Widget[]) => [...layout.map((w) => `${w.id}:${w.size}`), STUDIO_MARK, ACTIONS_MARK]

export function moveWidget(layout: Widget[], from: number, to: number): Widget[] {
  if (from === to || from < 0 || to < 0 || from >= layout.length || to >= layout.length) return layout
  const next = [...layout]
  const [w] = next.splice(from, 1)
  next.splice(to, 0, w)
  return next
}

export const resizeWidget = (layout: Widget[], id: WidgetId, size: WidgetSize) =>
  WIDGETS[id].sizes.includes(size) ? layout.map((w) => (w.id === id ? { ...w, size } : w)) : layout

// The resize handle steps through the widget's sizes, back to the smallest after the largest.
export function nextSize(w: Widget): WidgetSize {
  const sizes = WIDGETS[w.id].sizes
  return sizes[(sizes.indexOf(w.size) + 1) % sizes.length]
}

export const hiddenWidgets = (layout: Widget[]) => (Object.keys(WIDGETS) as WidgetId[]).filter((id) => !layout.some((w) => w.id === id))

export const addWidget = (layout: Widget[], id: WidgetId) =>
  layout.some((w) => w.id === id) ? layout : [...layout, { id, size: WIDGETS[id].size }]

export const removeWidget = (layout: Widget[], id: WidgetId) => layout.filter((w) => w.id !== id)

export const homeLayoutKey = ['home', 'layout'] as const

// updatedAt is the saved row's stamp (null: no row yet); a save goes through only if the row is still as it was read.
export interface SavedLayout { widgets: Widget[]; updatedAt: string | null }

// Row-level security returns only the caller's own row.
export async function fetchLayout(db: SupabaseClient<Database>): Promise<SavedLayout> {
  const { data, error } = await db.from('home_layouts').select('widgets, updated_at').maybeSingle()
  if (error) throw error
  return { widgets: parseLayout(data?.widgets ?? null), updatedAt: data?.updated_at ?? null }
}

export class LayoutChangedError extends Error {
  constructor() { super('Your layout changed in another tab. Reload to see it.') }
}

// Saves over the row as it was read, or refuses with LayoutChangedError if another tab saved since.
export async function saveLayout(db: SupabaseClient<Database>, userId: string, layout: Widget[], readAt: string | null): Promise<SavedLayout> {
  const row = { widgets: serializeLayout(layout), updated_at: new Date().toISOString() }
  const { data, error } = readAt === null
    ? await db.from('home_layouts').insert({ user_id: userId, ...row }).select('updated_at').maybeSingle()
    : await db.from('home_layouts').update(row).eq('user_id', userId).eq('updated_at', readAt).select('updated_at').maybeSingle()
  if (error?.code === '23505' || (!error && !data)) throw new LayoutChangedError() // a row appeared, or it moved on
  if (error) throw error
  return { widgets: layout, updatedAt: data!.updated_at }
}
