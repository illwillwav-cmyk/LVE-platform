// Field rules (Settings → Field rules): crew-safe, no money. One row everyone reads.
import { queryOptions } from '@tanstack/react-query'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/database.types'
import { createClient } from '@/lib/supabase/client'

export type FieldRules = Database['public']['Tables']['field_rules']['Row']
export type FieldRulesEdit = Partial<Pick<FieldRules, 'workday_starts' | 'workday_ends' | 'overtime_after_hours' | 'new_jobs_gc_daily_logs'>>

// Today's literals, used until the row has loaded (and what the row starts as).
export const FIELD_RULE_DEFAULTS = { workday_starts: '08:00', workday_ends: '16:00', overtime_after_hours: 40, new_jobs_gc_daily_logs: false }

export async function fetchFieldRules(db: SupabaseClient<Database>): Promise<FieldRules> {
  const { data, error } = await db.from('field_rules').select('*').single()
  if (error) throw error
  return data
}

export const fieldRulesQuery = queryOptions({ queryKey: ['field-rules'], queryFn: () => fetchFieldRules(createClient()), staleTime: 10 * 60_000 })

/** "07:00:00" → "07:00" (a time input's value). */
export const hhmm = (t: string | null | undefined, fallback: string) => (t && /^\d{2}:\d{2}/.test(t) ? t.slice(0, 5) : fallback)

/** The work day new visits start from. */
export const workday = (rules: Pick<FieldRules, 'workday_starts' | 'workday_ends'> | undefined) => ({
  starts: hhmm(rules?.workday_starts, FIELD_RULE_DEFAULTS.workday_starts), ends: hhmm(rules?.workday_ends, FIELD_RULE_DEFAULTS.workday_ends),
})

export async function saveFieldRules(db: SupabaseClient<Database>, patch: FieldRulesEdit): Promise<void> {
  const { data, error } = await db.from('field_rules').update(patch).eq('id', true).select('id')
  if (error) throw new Error(error.message, { cause: error })
  if (!data.length) throw new Error('Only people who can change settings can change the field rules.')
}
