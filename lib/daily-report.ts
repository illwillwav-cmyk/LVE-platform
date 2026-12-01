// Crew-safe: the daily report a tech files from the phone. Never imports a money module.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from './database.types'
import { insertOnce, uploadPhotos } from './field-log'
import { localToday } from './tech'

export const REPORT_REFUSED = 'This report was not accepted. The date is too far back, or you are no longer on this job. Ask the office.'
export interface DailyReportInput { id: string; jobId: string; reportDate: string; hours: number; workDone: string; teamNote?: string; photos: File[] }
export type SubmitResult = { ok: true; failedPhotos: File[] } | { ok: false; message: string }

// YYYY-MM-DD, `days` before `day`.
export function daysBefore(day: string, days: number): string {
  const d = new Date(`${day}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() - days)
  return d.toISOString().slice(0, 10)
}

// The first problem, or null. `today` is the phone's own date.
export function validateDailyReport(i: Pick<DailyReportInput, 'reportDate' | 'hours' | 'workDone'>, today: string): string | null {
  if (!i.workDone.trim()) return 'Say what was done.'
  if (!(i.hours >= 0.25 && i.hours <= 24)) return 'Hours must be between 0.25 and 24.'
  if (!/^\d{4}-\d{2}-\d{2}$/.test(i.reportDate)) return 'Pick a date.'
  if (i.reportDate > today) return 'The date can’t be in the future.'
  if (i.reportDate < daysBefore(today, 7)) return 'Reports can go back 7 days. Ask the office for anything older.'
  return null
}

// The report first, then its photos. A retry with the same id files nothing twice; a refused report touches no photo.
export async function submitDailyReport(db: SupabaseClient<Database>, userId: string, i: DailyReportInput): Promise<SubmitResult> {
  const message = validateDailyReport(i, localToday()) ?? await insertOnce(
    () => db.from('daily_reports').insert({ id: i.id, job_id: i.jobId, report_date: i.reportDate, hours: i.hours,
      work_done: i.workDone.trim(), team_note: (i.teamNote ?? '').trim(), author_id: userId }),   // the database stamps the author itself
    () => db.from('daily_reports').select('id').eq('id', i.id).maybeSingle(),
    REPORT_REFUSED, 'Couldn’t send.')
  if (message) return { ok: false, message }
  return { ok: true, failedPhotos: await uploadPhotos(db, userId, i.jobId, i.id, { daily_report_id: i.id }, i.photos) }
}
