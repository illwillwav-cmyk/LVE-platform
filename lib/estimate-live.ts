// Live estimates: merging another person's saved change (Supabase Realtime) into the estimate on screen.
// Design: docs/superpowers/specs/2026-12-02-lve-estimate-live-collab-design.md (repo root).
import { applyEdit, type EstimateData, type EstimateEdit } from '@/lib/estimate-data'

export const LIVE_TABLES = [
  'estimates', 'estimate_versions', 'estimate_sections', 'estimate_lines', 'estimate_line_components', 'estimate_labour_rates',
] as const
export type LiveTable = (typeof LIVE_TABLES)[number]
type Obj = Record<string, unknown>
export interface Change { table: LiveTable; eventType: 'INSERT' | 'UPDATE' | 'DELETE'; new: Obj; old: Obj }

export const rowKey = (table: LiveTable, r: Obj) =>
  table === 'estimate_labour_rates' ? `${table}:${r.version_id}:${r.labour_class_id}` : `${table}:${r.id}`

// The row and fields an own save updates, so its echo can be told apart. Adds and deletes need none: they merge as no-ops.
// shortcut: takeoff marks change a line's quantity in the database without this, so two quick marks can flicker the
// quantity once; track them here if that shows up.
export function ownWrite(d: EstimateData, e: EstimateEdit): { key: string; fields: string[] } | null {
  switch (e.type) {
    case 'line.update': return { key: `estimate_lines:${e.id}`, fields: Object.keys(e.patch) }
    case 'component.update': return { key: `estimate_line_components:${e.id}`, fields: Object.keys(e.patch) }
    case 'section.update': return { key: `estimate_sections:${e.id}`, fields: Object.keys(e.patch) }
    case 'settings.update': return { key: `estimate_versions:${d.version.id}`, fields: Object.keys(e.patch) }
    case 'rate.update': return { key: `estimate_labour_rates:${d.version.id}:${e.labourClassId}`, fields: ['cost_rate_cents'] }
    case 'estimate.update': return { key: `estimates:${d.estimate.id}`, fields: Object.keys(e.patch) }
    default: return null
  }
}

const ECHO_MS = 10_000
type Write = { fields: string[]; at: number }

// Own saves not yet heard back, per row, oldest first.
export class OwnWrites {
  private rows = new Map<string, Write[]>()

  add(w: { key: string; fields: string[] } | null, now = Date.now()): Write | null {
    if (!w) return null
    const entry = { fields: w.fields, at: now }
    this.rows.set(w.key, [...(this.rows.get(w.key) ?? []), entry])
    return entry
  }

  // A failed save sends no echo.
  remove(entry: Write | null) {
    if (!entry) return
    for (const [k, list] of this.rows) {
      const rest = list.filter((w) => w !== entry)
      if (rest.length) this.rows.set(k, rest)
      else this.rows.delete(k)
    }
  }

  // A change to the row arrived: it is taken as the oldest own save's echo. Fields that later own saves still have
  // coming keep what the screen has, so a quick second edit never flickers back to the first.
  take(key: string, now = Date.now()): { echo: boolean; protect: Set<string> } {
    const list = (this.rows.get(key) ?? []).filter((w) => now - w.at < ECHO_MS)
    const echo = list.length > 0
    list.shift()
    if (list.length) this.rows.set(key, list)
    else this.rows.delete(key)
    return { echo, protect: new Set(list.flatMap((w) => w.fields)) }
  }

  clear() {
    this.rows.clear()
  }
}

const omit = (r: Obj, protect: ReadonlySet<string>) => Object.fromEntries(Object.entries(r).filter(([k]) => !protect.has(k)))

// Insert, update or delete one row of a list that belongs to the open version. An insert of a row already there (one's
// own add coming back) and a delete of a row not there change nothing.
function upsert<T extends { id: string }>(rows: T[], c: Change, protect: ReadonlySet<string>, fix: (next: T, before?: T) => T = (n) => n): T[] {
  const id = c.new.id as string
  const before = rows.find((r) => r.id === id)
  if (!before) return [...rows, fix(c.new as T)]
  if (c.eventType === 'INSERT') return rows
  return rows.map((r) => (r.id === id ? fix({ ...r, ...omit(c.new, protect) } as T, r) : r))
}

const withList = <K extends 'sections' | 'lines' | 'components'>(d: EstimateData, k: K, rows: EstimateData[K]) =>
  rows === d[k] ? d : { ...d, [k]: rows }

// The estimate with one change merged in, the same object when it changes nothing, or 'reload' when only a fresh load
// can show it (another version made current, the customer or site changed: the joined names, the estimate deleted).
export function mergeChange(d: EstimateData, c: Change, protect: ReadonlySet<string> = new Set()): EstimateData | 'reload' {
  const vid = d.version.id
  if (c.eventType === 'DELETE') {
    const id = c.old.id as string
    switch (c.table) {
      case 'estimates': return id === d.estimate.id ? 'reload' : d
      case 'estimate_versions': return id === vid ? 'reload' : d
      case 'estimate_sections': return d.sections.some((s) => s.id === id) ? applyEdit(d, { type: 'section.delete', id }) : d
      case 'estimate_lines': return d.lines.some((l) => l.id === id) ? applyEdit(d, { type: 'line.delete', id }) : d
      case 'estimate_line_components':
        return d.components.some((x) => x.id === id) ? { ...d, components: d.components.filter((x) => x.id !== id) } : d
      case 'estimate_labour_rates': {
        const classId = c.old.labour_class_id as string
        if (c.old.version_id !== vid || !(classId in d.rates)) return d
        const { [classId]: _gone, ...rates } = d.rates
        return (void _gone, { ...d, rates })
      }
    }
  }
  const n = c.new
  switch (c.table) {
    case 'estimates': {
      if (n.id !== d.estimate.id) return d
      const moved = (['current_version_id', 'customer_id', 'property_id'] as const)
        .some((k) => !protect.has(k) && k in n && n[k] !== d.estimate[k])
      return moved ? 'reload' : { ...d, estimate: { ...d.estimate, ...omit(n, protect) } }
    }
    case 'estimate_versions': {
      if (n.id !== vid) return d
      const version = { ...d.version, ...omit(n, protect) }
      return { ...d, version, versions: d.versions.map((v) => (v.id === vid ? { ...v, locked_at: version.locked_at } : v)) }
    }
    case 'estimate_sections':
      return n.version_id === vid ? withList(d, 'sections', upsert(d.sections, c, protect)) : d
    case 'estimate_lines':
      // A line whose item is Programming/labour stays so (asProgramming): the change carries the copied type.
      return n.version_id === vid
        ? withList(d, 'lines', upsert(d.lines, c, protect, (l, before) => (before?.device_type === 'programming_labour' ? { ...l, device_type: before.device_type } : l)))
        : d
    case 'estimate_line_components':
      return d.lines.some((l) => l.id === n.line_id) ? withList(d, 'components', upsert(d.components, c, protect)) : d
    case 'estimate_labour_rates': {
      if (n.version_id !== vid || protect.has('cost_rate_cents')) return d
      const cents = n.cost_rate_cents as number
      return d.rates[n.labour_class_id as string] === cents ? d : { ...d, rates: { ...d.rates, [n.labour_class_id as string]: cents } }
    }
  }
}
