// The Late tag on /purchasing: a PO the crew needs before the job's next visit that will not be there in time.
import type { SupabaseClient } from '@supabase/supabase-js'
import { addCalendarDays, phoenixDay } from './az-clock'
import type { Database } from './database.types'
import { fetchAll } from './paging'

const NOT_ARRIVED = ['waiting_po', 'po_issued', 'ordered']

// Late: not arrived, and past its expected day or expected on or after the next visit day. With no expected day,
// Late once the visit is two days off or less.
export function poLate(po: { status: string; expected_date: string | null }, nextVisitDay: string | null, today: string): boolean {
  if (!NOT_ARRIVED.includes(po.status)) return false
  if (po.expected_date && po.expected_date < today) return true
  if (!nextVisitDay) return false
  return (po.expected_date ?? addCalendarDays(today, 2)) >= nextVisitDay
}

// Each job's earliest visit, as an Arizona day.
export function nextVisitDays(visits: { job_id: string; starts_at: string }[]): Map<string, string> {
  const out = new Map<string, string>()
  for (const v of [...visits].sort((a, b) => a.starts_at.localeCompare(b.starts_at))) {
    if (!out.has(v.job_id)) out.set(v.job_id, phoenixDay(new Date(v.starts_at)))
  }
  return out
}

export const nextVisitDaysKey = ['purchasing', 'next-visit-days'] as const
// Live visits not yet over; a visit under way still counts (its crew may be waiting on the PO).
export async function fetchNextVisitDays(db: SupabaseClient<Database>): Promise<Map<string, string>> {
  const now = new Date().toISOString()
  const rows = await fetchAll((from, to) => db.from('job_schedules').select('job_id, starts_at')
    .neq('status', 'cancelled').gt('ends_at', now).order('id').range(from, to))
  return nextVisitDays(rows)
}
