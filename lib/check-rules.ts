// Check rules (spec sections 5 and 7): office and supervisors read and edit the rules and their history; dismissals
// ("Ignore here") are per estimate and office only. Crew-safe: imports only database types, paging and the client.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from './database.types'
import { fetchAll } from './paging'
import { createClient } from './supabase/client'

export type CheckRule = Database['public']['Tables']['check_rules']['Row']
export type CheckRuleChange = Database['public']['Tables']['check_rule_changes']['Row']
export type Dismissal = Pick<Database['public']['Tables']['check_dismissals']['Row'], 'id' | 'rule_id' | 'section_id' | 'part' | 'shortfall'>

// Spec section 7, shown on the settings page. The numbers are the starting values; each rule's own are in its params.
export const STARTER_RULE_TEXT: Record<number, string> = {
  1: 'Every camera needs 1 cable run (unless "uses existing cabling").',
  2: 'PoE: cameras + WAPs ≤ switch ports and total PoE draw ≤ switch PoE watts, injectors counted (estimate or project).',
  3: 'Camera channels ≤ NVR recording channels (estimate or project).',
  4: 'An NVR needs a hard drive unless it includes storage.',
  5: 'Access-controlled doors (counted as locks) each need a reader, a door contact and a REX. Silenced by "door hardware by others".',
  6: 'Lock amps ≤ power supply amps and outputs, self-powered locks excluded.',
  7: 'Every card reader needs 1 composite/reader cable run.',
  8: 'Any maglock present: at least 1 fire-alarm interface per estimate. Note only.',
  9: 'Doors ≤ controller door capacity (estimate or project).',
  10: 'Every WAP needs 1 cable run (unless "uses existing cabling").',
  11: 'Copper horizontal runs (drops, cameras, WAPs) ≤ patch panel ports (estimate or project).',
  12: 'Head-end gear present but no UPS (estimate or project).',
  13: 'Cable over 500 ft and no cable support or conduit line at all. Note only, no quantity computed.',
  14: 'Every display needs a mount and a video cable run (Cat copper, Coax or Other).',
  15: 'Same item twice in one section.',
  16: 'Access control or CCTV present but no programming or commissioning labour. A Programming/labour line with a unit cost also warns: labour priced as material, use hours.',
  17: 'Horizontal cable present but no testing/certification, labelling or patch cords. Note.',
  18: 'Conduit or penetrations present but no firestop. Note.',
  19: 'Cat copper run too long; count marks on an unscaled sheet (takeoff).',
  20: 'Section with devices and 0 total hours. Per line: neither the line nor its components carry hours, type Other skipped.',
  21: 'Line with hours but no labour class or rate.',
  22: 'Line costs nothing.',
  23: 'Sell below cost, line or estimate. Office only: results never reach a supervisor.',
  24: 'Gross margin after overhead below the floor (default 20%). Office only: results never reach a supervisor.',
  25: 'Unit cost more than 3× above or below catalogue.',
  26: 'Cable line priced over $5/ft or quantity under 50 ft (per-box vs per-foot).',
  27: 'Unit cost more than 30% below catalogue. Note.',
}

// Starter rules first, in number order.
export const checkRulesQuery = {
  queryKey: ['check-rules'] as ['check-rules'],
  queryFn: (): Promise<CheckRule[]> => {
    const db = createClient()
    return fetchAll((from, to) =>
      db.from('check_rules').select('*').order('starter_no', { nullsFirst: false }).order('id').range(from, to),
    )
  },
}

// Newest first.
export const checkRuleChangesQuery = {
  queryKey: ['check-rule-changes'] as ['check-rule-changes'],
  queryFn: (): Promise<CheckRuleChange[]> => {
    const db = createClient()
    return fetchAll((from, to) =>
      db.from('check_rule_changes').select('*').order('created_at', { ascending: false }).order('id').range(from, to),
    )
  },
}

export const dismissalsKey = (estimateId: string) => ['check-dismissals', estimateId] as const

export function fetchDismissals(db: SupabaseClient<Database>, estimateId: string): Promise<Dismissal[]> {
  return fetchAll((from, to) =>
    db.from('check_dismissals').select('id, rule_id, section_id, part, shortfall').eq('estimate_id', estimateId)
      .order('id').range(from, to),
  )
}

// One dismissal per rule, section (null = the whole estimate) and part; ignoring again records the new shortfall.
export async function dismiss(db: SupabaseClient<Database>, estimateId: string, d: Omit<Dismissal, 'id'>): Promise<void> {
  const { error } = await db.from('check_dismissals')
    .upsert({ estimate_id: estimateId, ...d }, { onConflict: 'estimate_id,rule_id,section_id,part' })
  if (error) throw error
}

export async function undismiss(db: SupabaseClient<Database>, id: string): Promise<void> {
  const { error } = await db.from('check_dismissals').delete().eq('id', id)
  if (error) throw error
}
