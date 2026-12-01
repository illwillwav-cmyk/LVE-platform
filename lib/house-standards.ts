// House standards (spec section 3): read and saved by office and supervisors through the two definer functions,
// never from company_settings. Crew-safe: imports only database types, paging and the client.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from './database.types'
import { fetchAll } from './paging'
import { createClient } from './supabase/client'

export interface HouseStandards {
  cable_ft_per_camera: number
  cable_ft_per_wap: number
  cable_ft_per_drop: number
  cable_ft_per_reader: number
  service_loop_ft: number
  default_cable_waste_bp: number
  default_material_waste_bp: number
  default_material_markup_bp: number
  margin_floor_bp: number
}
export type HouseStandardChange = Database['public']['Tables']['house_standard_changes']['Row']

export const houseStandardsQuery = {
  queryKey: ['house-standards'] as ['house-standards'],
  queryFn: async (): Promise<HouseStandards> => {
    const { data, error } = await createClient().rpc('house_standards').single()
    if (error) throw error
    return data
  },
}

// Newest first.
export const houseStandardChangesQuery = {
  queryKey: ['house-standard-changes'] as ['house-standard-changes'],
  queryFn: (): Promise<HouseStandardChange[]> => {
    const db = createClient()
    return fetchAll((from, to) =>
      db.from('house_standard_changes').select('*').order('created_at', { ascending: false }).order('id').range(from, to),
    )
  },
}

export async function saveHouseStandards(db: SupabaseClient<Database>, patch: Partial<HouseStandards>): Promise<void> {
  const { error } = await db.rpc('save_house_standards', { p: patch })
  if (error) throw error
}
