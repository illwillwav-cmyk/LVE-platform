// Crew-safe: imports only the Supabase client and the database types, never a money module.
import type { Database } from '@/lib/database.types'
import { createClient } from '@/lib/supabase/client'

// A phase job reads J-1001-2; a stand-alone job J-1001.
export const jobLabel = (jobNumber: number, phaseNo?: number | null) => phaseNo ? `J-${jobNumber}-${phaseNo}` : `J-${jobNumber}`

// One section of a job's accepted bid as job_budget gives it: hours and material only, never labour dollars or sell.
export type BudgetRow = {
  section_id: string; section_name: string; sort_order: number; is_alternate: boolean
  labour_hours: number; material_cost_cents: number
}
// The field job page's job: the same shape as the office's JobData['job'], with the budget in place of the baseline.
export interface FieldJobData {
  job: Database['public']['Tables']['jobs']['Row'] & {
    estimate: { id: string; estimate_number: number | null } | null; project: { title: string } | null; baselineVersionNo: number | null
  }
  budget: BudgetRow[] // sort_order ascending
  materials: Database['public']['Tables']['job_materials']['Row'][] // sort_order ascending
  // Closed hours by section (null = not on a bid section). Plain rows, not a Map: the offline cache stores this as JSON.
  hoursUsed: { section_id: string | null; hours: number }[]
}

type Profile = Pick<Database['public']['Tables']['profiles']['Row'], 'id' | 'full_name' | 'role'>

// The office reads every profile; under row-level security a tech gets only their own row.
export const profilesQuery = {
  queryKey: ['profiles'] as ['profiles'],
  staleTime: 5 * 60_000,
  queryFn: async (): Promise<Profile[]> => {
    const { data, error } = await createClient().from('profiles').select('id, full_name, role').order('full_name')
    if (error) throw error
    return data
  },
}
