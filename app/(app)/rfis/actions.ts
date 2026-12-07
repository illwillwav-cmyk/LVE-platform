'use server'

import { randomBytes } from 'node:crypto'
import { viewingAsRefusal } from '@/lib/view-as'
import { ForbiddenError, requireOffice } from '@/lib/auth'
import type { Database, Json } from '@/lib/database.types'
import { buildRfiSnapshot, cleanSections, defaultRfiHeader, isRfiCode, parseResponsibility, rfiProblem, type RfiQuestion, type RfiSection } from '@/lib/rfi'
import { distinctRecent, withNewIds } from '@/lib/rfi-library'
import { fetchRfiParent } from '@/lib/rfi-parent'

type Result<T = object> = ({ ok: true } & T) | { ok: false; message: string }
type RfiUpdate = Database['public']['Tables']['rfis']['Update']

const EDITABLE = ['to_text', 'from_text', 'contact_text', 'project_text', 'site_text', 'job_no_text', 'subject',
  'response_needed_by', 'cost_impact', 'schedule_impact', 'background', 'responsibility', 'sections'] as const
const COPIED = ['to_text', 'project_text', 'site_text', 'job_no_text', 'from_text', 'contact_text', 'subject',
  'response_needed_by', 'cost_impact', 'schedule_impact', 'background', 'responsibility', 'sections'] as const

async function office() {
  const readOnly = await viewingAsRefusal()
  if (readOnly) return { message: readOnly.message }
  try {
    return { db: (await requireOffice()) }
  } catch (e) {
    if (e instanceof ForbiddenError) return { message: 'Only office users can do this.' }
    throw e
  }
}

export async function createRfi(input: { estimateId?: string; jobId?: string; copyFrom?: string; templateId?: string }): Promise<Result<{ id: string }>> {
  const o = await office()
  if (!o.db) return { ok: false, message: o.message }
  const { supabase: db, userId } = o.db
  let base: Database['public']['Tables']['rfis']['Insert']
  if (input.copyFrom) {
    const src = await db.from('rfis').select('*').eq('id', input.copyFrom).maybeSingle()
    if (src.error) throw src.error
    if (!src.data) return { ok: false, message: 'That RFI was not found.' }
    // the parent's customer may have changed since the source was written
    const parent = await fetchRfiParent(db, src.data)
    if (!parent) return { ok: false, message: 'Could not find the customer for this RFI.' }
    base = { estimate_id: src.data.estimate_id, job_id: src.data.job_id, customer_id: parent.customerId }
    for (const k of COPIED) Object.assign(base, { [k]: src.data[k] })
  } else {
    if (!input.estimateId === !input.jobId) return { ok: false, message: 'An RFI belongs to one estimate or one job.' }
    const ids = { estimate_id: input.estimateId ?? null, job_id: input.jobId ?? null }
    const parent = await fetchRfiParent(db, ids)
    if (!parent) return { ok: false, message: 'Could not find the customer for this RFI.' }
    const [last, profile, auth] = await Promise.all([
      db.from('rfis').select('from_text, contact_text').eq('created_by', userId).order('created_at', { ascending: false }).limit(1).maybeSingle(),
      db.from('profiles').select('full_name').eq('id', userId).maybeSingle(),
      db.auth.getUser(),
    ])
    const me = last.data
      ? { from: last.data.from_text, contact: last.data.contact_text }
      : { from: profile.data?.full_name ?? '', contact: auth.data.user?.email ?? '' }
    base = { ...ids, customer_id: parent.customerId, ...defaultRfiHeader(parent, me) }
    let responsibility = ''
    if (input.templateId) {
      const t = await db.from('rfi_templates').select('background, responsibility, sections').eq('id', input.templateId).maybeSingle()
      if (t.error) throw t.error
      if (!t.data) return { ok: false, message: 'That template was not found.' }
      base.background = t.data.background
      base.sections = cleanSections(t.data.sections).map((sec) => ({ ...sec, id: crypto.randomUUID(), questions: sec.questions.map(withNewIds) })) as unknown as NonNullable<Json>
      responsibility = t.data.responsibility
    }
    if (!responsibility.trim()) {
      const prev = await db.from('rfis').select('responsibility').eq('customer_id', parent.customerId).neq('responsibility', '').order('created_at', { ascending: false }).limit(1).maybeSingle()
      responsibility = prev.data?.responsibility ?? ''
    }
    base.responsibility = responsibility
  }
  const made = await db.from('rfis').insert(base).select('id').single()
  if (made.error) return { ok: false, message: 'Could not create the RFI.' }
  return { ok: true, id: made.data.id }
}

export async function saveRfi(id: string, patch: Pick<RfiUpdate, typeof EDITABLE[number]>): Promise<Result> {
  const o = await office()
  if (!o.db) return { ok: false, message: o.message }
  const bad = Object.keys(patch).find((k) => !(EDITABLE as readonly string[]).includes(k))
  if (bad) return { ok: false, message: `Cannot change ${bad}.` }
  // per-question rule only; the subject and question presence are checked at send
  if (patch.sections && (patch.sections as unknown as RfiSection[]).some((sec) => sec.questions.some((q) => q.choices.filter((c) => c.trim()).length > 6)))
    return { ok: false, message: 'A question can have at most 6 choices.' }
  const r = await o.db.supabase.from('rfis').update(patch).eq('id', id).select('id')
  if (r.error) return { ok: false, message: 'Could not save the RFI.' }
  if (!r.data?.length) return { ok: false, message: 'Only a draft can be edited.' }
  return { ok: true }
}

export async function deleteRfi(id: string): Promise<Result> {
  const o = await office()
  if (!o.db) return { ok: false, message: o.message }
  const r = await o.db.supabase.from('rfis').delete().eq('id', id).select('id')
  if (r.error) return { ok: false, message: 'Could not delete the RFI.' }
  if (!r.data?.length) return { ok: false, message: 'Only a draft can be deleted.' }
  return { ok: true }
}

export async function setRfiCode(customerId: string, code: string): Promise<Result> {
  const o = await office()
  if (!o.db) return { ok: false, message: o.message }
  if (!isRfiCode(code)) return { ok: false, message: 'A code is 2 to 12 capital letters or digits.' }
  const db = o.db.supabase
  const r = await db.from('customers').update({ rfi_code: code }).eq('id', customerId).select('id')
  if (r.error?.code === '23505') {
    const other = await db.from('customers').select('name, company_name').eq('rfi_code', code).maybeSingle()
    return { ok: false, message: `${code} is used by ${other.data?.company_name || other.data?.name || 'another customer'}; choose another.` }
  }
  if (r.error?.message.includes('code already used on an RFI')) return { ok: false, message: `${code} is already on another customer's RFI; choose another.` }
  if (r.error) return { ok: false, message: 'Could not save the code.' }
  return { ok: true }
}

const SEND_REFUSALS: Record<string, string> = {
  'customer has no RFI code': "Set the customer's RFI code first.",
  'RFI number already used': "That RFI number is already used. Change the customer's RFI code.",
  'rfi is not a draft': 'This RFI was already sent.',
}

export async function sendRfi(id: string): Promise<Result<{ number: string; url: string }>> {
  const o = await office()
  if (!o.db) return { ok: false, message: o.message }
  const db = o.db.supabase
  const row = await db.from('rfis').select('*').eq('id', id).maybeSingle()
  if (row.error) throw row.error
  if (!row.data) return { ok: false, message: 'That RFI was not found.' }
  const sections = buildRfiSnapshot(row.data, '').sections
  const problem = rfiProblem({ subject: row.data.subject, sections })
  if (problem) return { ok: false, message: problem }
  const parent = await fetchRfiParent(db, row.data)
  if (!parent) return { ok: false, message: 'Could not find the customer for this RFI.' }
  // The estimate's customer can change after the draft was made; number under the current one.
  if (parent.customerId !== row.data.customer_id) {
    const moved = await db.from('rfis').update({ customer_id: parent.customerId }).eq('id', id).select('id')
    if (moved.error) return { ok: false, message: 'Could not send the RFI.' }
    if (!moved.data?.length) return { ok: false, message: 'This RFI was already sent.' }
  }
  const snapshot = buildRfiSnapshot(row.data, parent.customerLine)
  const token = randomBytes(32).toString('base64url') // 256 bits; compared only in the database
  const sent = await db.rpc('send_rfi', { p_rfi: id, p_token: token, p_snapshot: snapshot as unknown as Json })
  if (sent.error) return { ok: false, message: SEND_REFUSALS[sent.error.message] ?? 'Could not send the RFI.' }
  return { ok: true, number: sent.data, url: `${process.env.NEXT_PUBLIC_SITE_URL}/r/${token}` }
}

const dupName = (name: string) => `A template named "${name}" already exists.`

export async function saveRfiTemplate(rfiId: string, name: string, replace = false): Promise<Result<{ id: string }> | { ok: false; message: string; clash: true }> {
  const o = await office()
  if (!o.db) return { ok: false, message: o.message }
  const { supabase: db, userId } = o.db
  name = name.trim()
  if (!name || name.length > 80) return { ok: false, message: 'A template name is 1 to 80 characters.' }
  const src = await db.from('rfis').select('*').eq('id', rfiId).maybeSingle()
  if (src.error) throw src.error
  if (!src.data) return { ok: false, message: 'That RFI was not found.' }
  // once sent, the snapshot is what the customer saw
  const snap = src.data.status !== 'draft' ? buildRfiSnapshotFields(src.data.snapshot) : null
  const fields = snap ?? { background: src.data.background, responsibility: src.data.responsibility, sections: cleanSections(src.data.sections) }
  const body = { name, background: fields.background, responsibility: fields.responsibility, sections: fields.sections as unknown as NonNullable<Json> }
  const ins = await db.from('rfi_templates').insert({ ...body, created_by: userId }).select('id').single()
  if (!ins.error) return { ok: true, id: ins.data.id }
  if (ins.error.code !== '23505') return { ok: false, message: 'Could not save the template.' }
  if (!replace) return { ok: false, message: dupName(name), clash: true }
  // ilike is case-insensitive; escape its wildcards so the name matches literally
  const old = await db.from('rfi_templates').select('id').ilike('name', name.replace(/[\\%_]/g, '\\$&')).maybeSingle()
  if (!old.data) return { ok: false, message: 'Could not save the template.' }
  const up = await db.from('rfi_templates').update(body).eq('id', old.data.id).select('id').single()
  if (up.error) return { ok: false, message: 'Could not save the template.' }
  return { ok: true, id: up.data.id }
}

function buildRfiSnapshotFields(snapshot: Json | null) {
  if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) return null
  const s = snapshot as Record<string, unknown>
  return {
    background: typeof s.background === 'string' ? s.background : '',
    responsibility: typeof s.responsibility === 'string' ? s.responsibility : '',
    sections: cleanSections(s.sections),
  }
}

export async function renameRfiTemplate(id: string, name: string): Promise<Result> {
  const o = await office()
  if (!o.db) return { ok: false, message: o.message }
  name = name.trim()
  if (!name || name.length > 80) return { ok: false, message: 'A template name is 1 to 80 characters.' }
  const r = await o.db.supabase.from('rfi_templates').update({ name }).eq('id', id).select('id')
  if (r.error?.code === '23505') return { ok: false, message: dupName(name) }
  if (r.error) return { ok: false, message: 'Could not rename the template.' }
  if (!r.data?.length) return { ok: false, message: 'That template was not found.' }
  return { ok: true }
}

export async function deleteRfiTemplate(id: string): Promise<Result> {
  const o = await office()
  if (!o.db) return { ok: false, message: o.message }
  const r = await o.db.supabase.from('rfi_templates').delete().eq('id', id)
  if (r.error) return { ok: false, message: 'Could not delete the template.' }
  return { ok: true }
}

export async function listRfiTemplates(): Promise<Result<{ templates: { id: string; name: string; created_at: string }[] }>> {
  const o = await office()
  if (!o.db) return { ok: false, message: o.message }
  const r = await o.db.supabase.from('rfi_templates').select('id, name, created_at').order('name')
  if (r.error) return { ok: false, message: 'Could not load the templates.' }
  return { ok: true, templates: r.data ?? [] }
}

// Questions and responsibility lines used before: sent/answered snapshots and templates only, never drafts.
export async function rfiLibrary(): Promise<Result<{ questions: RfiQuestion[]; lines: { who: string; what: string }[] }>> {
  const o = await office()
  if (!o.db) return { ok: false, message: o.message }
  const db = o.db.supabase
  const [rfis, tpls] = await Promise.all([
    db.from('rfis').select('snapshot, sent_at, created_at').in('status', ['sent', 'answered']).order('sent_at', { ascending: false }).limit(500),
    db.from('rfi_templates').select('sections, responsibility, created_at').order('created_at', { ascending: false }).limit(500),
  ])
  if (rfis.error || tpls.error) return { ok: false, message: 'Could not load the library.' }
  const src = [
    ...(rfis.data ?? []).map((r) => ({ at: r.sent_at ?? r.created_at, f: buildRfiSnapshotFields(r.snapshot) })),
    ...(tpls.data ?? []).map((t) => ({ at: t.created_at, f: { responsibility: t.responsibility, sections: cleanSections(t.sections) } })),
  ].sort((a, b) => b.at.localeCompare(a.at))
  const questions = distinctRecent(src.flatMap((x) => x.f?.sections.flatMap((sec) => sec.questions) ?? []), (q) => q.text)
  const lines = distinctRecent(src.flatMap((x) => parseResponsibility(x.f?.responsibility ?? '')), (l) => `${l.who}: ${l.what}`)
  return { ok: true, questions, lines }
}
