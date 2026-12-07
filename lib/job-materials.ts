// Crew-safe: no money module, ever (only the Supabase types).
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/database.types'

type Line = { item_id: string | null; description: string; manufacturer: string; part_number: string; unit: string; quantity: number
  id?: string; ordered_at?: string | null; ordered_by_name?: string; ordered_note?: string }

export interface MaterialTotal<R extends Line = Line> {
  key: string; description: string; manufacturer: string; part_number: string; unit: string; quantity: number
  ids: string[]
  sample: R // the first member row, for matching it to a PO
  ordered: { at: string; by: string; note: string } | null // only when every member is marked ordered (the latest mark)
  partly: { ordered: number; of: number } | null // some members marked: their quantity of the whole
  openIds: string[] // the members not marked yet, for Mark ordered
}

// One line per part across the whole job: deducts net off, and a part that nets to nothing is left out.
export function materialTotals<R extends Line>(rows: R[]): MaterialTotal<R>[] {
  const groups = new Map<string, { t: MaterialTotal<R>; members: R[] }>()
  for (const r of rows) {
    const key = r.item_id ?? `${r.description}|${r.unit}`
    const g = groups.get(key)
    if (g) { g.t.quantity += r.quantity; g.members.push(r) }
    else groups.set(key, { members: [r], t: { key, description: r.description, manufacturer: r.manufacturer, part_number: r.part_number,
      unit: r.unit, quantity: r.quantity, ids: [], sample: r, ordered: null, partly: null, openIds: [] } })
  }
  return [...groups.values()]
    .map(({ t, members }) => {
      // Deducts (quantity <= 0) are never bought, so they never hold a part back from Ordered (as in job_flow_counts).
      const live = members.filter((m) => m.quantity > 0)
      const marked = live.filter((m) => m.ordered_at)
      const last = marked.reduce<R | null>((a, m) => (!a || m.ordered_at! > a.ordered_at! ? m : a), null)
      const qty = (rs: R[]) => Math.round(rs.reduce((n, m) => n + m.quantity, 0) * 1e4) / 1e4
      const ids = (rs: R[]) => rs.flatMap((m) => (m.id ? [m.id] : []))
      return {
        ...t, quantity: Math.round(t.quantity * 1e4) / 1e4, ids: ids(members),
        ordered: last && marked.length === live.length ? { at: last.ordered_at!, by: last.ordered_by_name ?? '', note: last.ordered_note ?? '' } : null,
        partly: marked.length > 0 && marked.length < live.length ? { ordered: qty(marked), of: qty(live) } : null,
        openIds: ids(live.filter((m) => !m.ordered_at)),
      }
    })
    .filter((g) => g.quantity > 0)
    .sort((a, b) => a.description.localeCompare(b.description) || a.part_number.localeCompare(b.part_number) || a.unit.localeCompare(b.unit))
}

export async function markMaterialsOrdered(db: SupabaseClient<Database>, ids: string[], note: string): Promise<number> {
  const { data, error } = await db.rpc('mark_materials_ordered', { p_ids: ids, p_note: note })
  if (error) throw error
  return data ?? 0
}

export async function unmarkMaterialsOrdered(db: SupabaseClient<Database>, ids: string[]): Promise<number> {
  const { data, error } = await db.rpc('unmark_materials_ordered', { p_ids: ids })
  if (error) throw error
  return data ?? 0
}
