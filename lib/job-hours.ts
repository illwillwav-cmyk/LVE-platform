// Crew-safe: imports only the Supabase client, database types, and paging. Never imports money/costing modules.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/database.types'
import { fetchAll } from '@/lib/paging'

export type HoursUsedRow = { job_id: string; section_id: string | null; hours: number }

// Only the jobs asked for; none given = every job the caller can see.
export async function fetchHoursUsed(
  db: Pick<SupabaseClient<Database>, 'rpc'>,
  jobIds?: string[],
): Promise<HoursUsedRow[]> {
  const rows = await fetchAll((from, to) =>
    // (job_id, section_id) is the group key, so this order is unique and pages don't overlap.
    db.rpc('job_hours_used', jobIds ? { p_job_ids: jobIds } : {}).order('job_id').order('section_id').range(from, to),
  )
  return rows.map((r) => ({ job_id: r.job_id, section_id: r.section_id, hours: Number(r.hours) }))
}

