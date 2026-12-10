// Office and supervisors: meeting reports, their upload and the full action item list (design
// 2026-12-10-lve-meeting-reports). The crew-safe half is lib/action-items.ts.
import type { SupabaseClient } from '@supabase/supabase-js'
import { ACTION_ITEM_COLUMNS, type ActionItem } from './action-items'
import type { Database, Json } from './database.types'

export type ActionsFile = {
  schema: 'alv-lve-actions/v1'
  source: { report: string; reportType: string; reportDate: string; file: string }
  generatedAt?: string
  items: { id: string; title: string; [k: string]: unknown }[]
}
export type ImportResult = { report_id: string; new: number; updated: number; matched: number; missing: string[]; pdfError?: string }
export type MeetingReport = Database['public']['Tables']['meeting_reports']['Row']

const BUCKET = 'meeting-reports'
export const meetingReportsKey = ['meetings', 'reports'] as const
export const meetingReportKey = (id: string) => ['meetings', 'report', id] as const
export const meetingItemsKey = (state: string) => ['meetings', 'items', state] as const

// The same checks the database makes, so a bad file is refused before anything is sent.
export function parseActionsFile(text: string): { ok: true; payload: ActionsFile } | { ok: false; message: string } {
  let p: unknown
  try { p = JSON.parse(text) } catch { return { ok: false, message: "That file isn't readable JSON." } }
  const f = p as Partial<ActionsFile> | null
  if (!f || f.schema !== 'alv-lve-actions/v1' || !Array.isArray(f.items) || typeof f.source?.file !== 'string'
    || (f.generatedAt != null && Number.isNaN(Date.parse(f.generatedAt)))) {
    return { ok: false, message: "That file isn't an LVE action list (alv-lve-actions/v1)." }
  }
  if (f.source.reportDate != null && f.source.reportDate !== '' && !isDate(f.source.reportDate)) {
    return { ok: false, message: `The report date isn't a date ("${f.source.reportDate}").` }
  }
  for (const [n, i] of f.items.entries()) {
    const item = `Item ${n + 1}`
    if (typeof i?.id !== 'string' || !i.id.trim() || typeof i.title !== 'string' || !i.title.trim()) return { ok: false, message: `${item} has no id or title.` }
    if (i.due != null && i.due !== '' && !isDate(i.due)) return { ok: false, message: `${item} has a due date that isn't a date ("${String(i.due)}").` }
    if (i.priority != null && i.priority !== '' && i.priority !== 'high' && i.priority !== 'normal') return { ok: false, message: `${item} has an unknown priority ("${String(i.priority)}").` }
    if (i.owners != null && !Array.isArray(i.owners)) return { ok: false, message: `${item} has a bad owners list.` }
  }
  return { ok: true, payload: f as ActionsFile }
}

// A real calendar day, written YYYY-MM-DD (what the database's date type takes).
const isDate = (v: unknown) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`))

// The PDF must be the one the action list names, so a re-upload never puts another meeting's PDF on a report.
export function pdfMismatch(pdf: File, payload: ActionsFile): string | null {
  return pdf.name.toLowerCase() === payload.source.file.toLowerCase() ? null : `That PDF isn't ${payload.source.file}.`
}

export function pairUpload(files: File[]): { json: File | null; pdf: File | null; message?: string } {
  const json = files.filter((f) => /\.json$/i.test(f.name))
  const pdf = files.filter((f) => /\.pdf$/i.test(f.name))
  if (json.length > 1 || pdf.length > 1) return { json: null, pdf: null, message: 'Pick one report at a time.' }
  if (!json.length) return { json: null, pdf: pdf[0] ?? null, message: pdf.length ? 'Add the .actions.json file too.' : 'Pick the report\'s .actions.json and PDF.' }
  return { json: json[0], pdf: pdf[0] ?? null }
}

export function importSummary(r: ImportResult): string {
  const n = r.new + r.updated
  const head = `${n} item${n === 1 ? '' : 's'}: ${r.new} new, ${r.updated} updated.`
  const missing = r.missing.length ? ` Not in LVE yet: ${r.missing.join(', ')}.` : ''
  const pdf = r.pdfError ? ` The PDF didn't upload (${r.pdfError}): use Add PDF on the report.` : ''
  return head + missing + pdf
}

export async function uploadReportPdf(db: SupabaseClient<Database>, reportId: string, pdf: File): Promise<void> {
  const path = `${reportId}.pdf`
  const up = await db.storage.from(BUCKET).upload(path, pdf, { upsert: true, contentType: 'application/pdf' })
  if (up.error) throw up.error
  const { error } = await db.from('meeting_reports').update({ pdf_path: path }).eq('id', reportId)
  if (error) throw error
}

export async function importReport(db: SupabaseClient<Database>, payload: ActionsFile, pdf: File | null): Promise<ImportResult> {
  const { data, error } = await db.rpc('import_meeting_report', { p: payload as unknown as Json })
  if (error) throw error
  const r = data as unknown as ImportResult
  // The items are in (and their owners told) once the call above returns: a PDF that fails now is reported, not thrown.
  if (pdf) await uploadReportPdf(db, r.report_id, pdf).catch((e: Error) => { r.pdfError = e.message })
  return r
}

export type ReportRow = MeetingReport & { open: number; total: number }
export async function fetchReports(db: SupabaseClient<Database>): Promise<ReportRow[]> {
  const { data, error } = await db.from('meeting_reports').select('*, items:meeting_action_items(status)')
    .order('report_date', { ascending: false, nullsFirst: false }).order('uploaded_at', { ascending: false })
  if (error) throw error
  return data.map(({ items, ...r }) => ({ ...r, total: items.length, open: items.filter((i) => i.status === 'open').length }))
}

export async function fetchReport(db: SupabaseClient<Database>, id: string): Promise<{ report: MeetingReport; items: ActionItem[] } | null> {
  const [r, i] = await Promise.all([
    db.from('meeting_reports').select('*').eq('id', id).maybeSingle(),
    db.from('meeting_action_items').select(ACTION_ITEM_COLUMNS).eq('report_id', id).order('position'),
  ])
  if (r.error) throw r.error
  if (i.error) throw i.error
  return r.data ? { report: r.data, items: i.data as unknown as ActionItem[] } : null
}

export type ItemWithReport = ActionItem & { report: Pick<MeetingReport, 'id' | 'report' | 'report_date'> | null }
export const ITEMS_LIMIT = 2000
// Open, done or both, filtered in the database; the page says so when it hits the limit.
export async function fetchAllItems(db: SupabaseClient<Database>, state: 'open' | 'done' | 'all'): Promise<ItemWithReport[]> {
  let q = db.from('meeting_action_items').select(`${ACTION_ITEM_COLUMNS}, report:meeting_reports(id, report, report_date)`)
  if (state !== 'all') q = q.eq('status', state)
  const { data, error } = await q.order('due', { nullsFirst: false }).order('id').limit(ITEMS_LIMIT)
  if (error) throw error
  return data as unknown as ItemWithReport[]
}

export async function pdfUrl(db: SupabaseClient<Database>, path: string): Promise<string> {
  const { data, error } = await db.storage.from(BUCKET).createSignedUrl(path, 600)
  if (error) throw error
  return data.signedUrl
}
