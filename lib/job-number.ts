// Office only: next_job_number refuses a tech.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/database.types'
import { jobLabel } from '@/lib/job-common'

// "1042", "J-1042", "j1042" → 1042; "J-0042" → 42; anything else, or 0 → null.
export function parseJobNumber(text: string): number | null {
  const n = Number(/^\s*(?:j-?)?(\d{1,6})\s*$/i.exec(text)?.[1])
  return n >= 1 ? n : null
}

// The Job number box. typed === null: untouched, so it shows the suggestion and follows a fresh one.
// Once typed, the text is the user's. A suggestion above 999999 (the run is used up) counts as none.
export function jobNumberInput(typed: string | null, suggestion: number | null): { text: string; value: number | null; error: string | null } {
  const text = typed ?? (suggestion === null || suggestion > 999999 ? '' : jobLabel(suggestion))
  const value = parseJobNumber(text)
  return { text, value, error: text !== '' && value === null ? 'Use a number from 1 to 999999, like J-1042.' : null }
}

// A typed number far above the run moves every later job up for good, so it is asked about first. A number an
// unlinked Jobber job holds (jobberNumbers) is a warning too, not a block: the database refuses it on submit.
export function jobNumberWarning(value: number, suggestion: number | null, jobberNumbers: number[] = []): string | null {
  if (jobberNumbers.includes(value)) return `${jobLabel(value)} is Jobber job #${value}. Pick it above to link it.`
  if (suggestion === null || value <= suggestion + 100) return null
  return `${jobLabel(value)} is far above the next number, ${jobLabel(suggestion)}. Every later job will be numbered after it, and a job number can never be changed or reused.`
}

export const nextJobNumberKey = ['next-job-number'] as const

// A suggestion only: the number is taken by the jobs insert, never by this read.
export async function fetchNextJobNumber(db: SupabaseClient<Database>): Promise<number> {
  const { data, error } = await db.rpc('next_job_number')
  if (error) throw error
  return data
}

// A project's number, from any of its jobs (cancelled included: a project keeps its number); null when it has none yet.
export async function fetchProjectJobNumber(db: SupabaseClient<Database>, projectEstimateId: string): Promise<number | null> {
  const { data, error } = await db.from('jobs').select('job_number').eq('project_estimate_id', projectEstimateId).limit(1)
  if (error) throw error
  return data[0]?.job_number ?? null
}

// The database refused a job number someone else has (typed, or a suggestion used first): the message for
// under the box and a fresh suggestion (null if that read fails). Any other error: null, and no call is made.
export async function jobNumberRefusal(db: SupabaseClient<Database>, error: { message: string }, tried: number):
  Promise<{ message: string; next: number | null } | null> {
  if (error.message !== 'job number is already in use') return null
  const next = await fetchNextJobNumber(db).catch(() => null)
  return { message: `${jobLabel(tried)} is already used by another job. Pick another number.`, next }
}
