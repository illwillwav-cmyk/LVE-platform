import type { Database } from '@/lib/database.types'

export type EstimateStatus = Database['public']['Enums']['estimate_status']
const STATUSES: EstimateStatus[] = ['draft', 'sent', 'viewed', 'accepted', 'declined', 'expired']

export function pipelineTotals(rows: { status: EstimateStatus; valueCents: number }[]) {
  const byStatus = Object.fromEntries(STATUSES.map((s) => [s, { count: 0, valueCents: 0 }])) as Record<EstimateStatus, { count: number; valueCents: number }>
  for (const r of rows) {
    byStatus[r.status].count++
    byStatus[r.status].valueCents += r.valueCents
  }
  const b = byStatus
  const decided = b.accepted.count + b.declined.count + b.expired.count
  return {
    openValueCents: b.draft.valueCents + b.sent.valueCents + b.viewed.valueCents,
    wonValueCents: b.accepted.valueCents,
    winRateBp: decided === 0 ? null : Math.round((b.accepted.count * 10000) / decided),
    byStatus,
  }
}

export function ageDays(createdAt: string, now: Date): number {
  return Math.max(0, Math.floor((now.getTime() - new Date(createdAt).getTime()) / 86_400_000))
}

// THE rule for a project's value: its phases that are open or accepted. lib/project.ts imports it.
export const countsInValue = (s: EstimateStatus) => s !== 'declined' && s !== 'expired'

// What the tiles and chips count: phases and stand-alone estimates, never a project row.
export const countable = <T extends { is_project: boolean }>(rows: T[]): T[] => rows.filter((r) => !r.is_project)

export interface PipelineRow<T> { row: T; depth: 0 | 1; valueCents: number }

// A project once, its listed phases beneath it in phase order; `text` is the search box, `rest` every other filter.
export function pipelineRows<T extends { id: string; is_project: boolean; parent_estimate_id: string | null; phase_no: number | null; value_cents: number; status: EstimateStatus }>(
  rows: T[], m: { text: (r: T) => boolean; rest: (r: T) => boolean },
): PipelineRow<T>[] {
  const byId = new Map(rows.map((r) => [r.id, r]))
  const phases = new Map<string, T[]>()
  for (const r of rows) if (r.parent_estimate_id) phases.set(r.parent_estimate_id, [...(phases.get(r.parent_estimate_id) ?? []), r])
  const out: PipelineRow<T>[] = []
  for (const r of rows) {
    if (r.parent_estimate_id && byId.has(r.parent_estimate_id)) continue   // listed under its project
    if (!r.is_project) {
      if (m.text(r) && m.rest(r)) out.push({ row: r, depth: 0, valueCents: r.value_cents })
      continue
    }
    const all = phases.get(r.id) ?? []
    const listed = all.filter((p) => m.rest(p) && (m.text(p) || m.text(r))).sort((a, b) => a.phase_no! - b.phase_no!)
    if (listed.length === 0 && !(all.length === 0 && m.text(r) && m.rest(r))) continue
    const value = listed.reduce((sum, p) => sum + (countsInValue(p.status) ? p.value_cents : 0), 0)
    out.push({ row: r, depth: 0, valueCents: value }, ...listed.map((p) => ({ row: p, depth: 1 as const, valueCents: p.value_cents })))
  }
  return out
}
