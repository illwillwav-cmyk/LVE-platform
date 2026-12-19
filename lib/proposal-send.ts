// Server-only cores of the send and email proposal actions. They take the caller's own client, so the guards
// (view-as, office) stay in the 'use server' action files and the MCP tools. Never import this from crew code.
import { randomBytes } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import { phoenixToday } from '@/lib/az-clock'
import type { Database, Json } from '@/lib/database.types'
import { emailConfigured, emailFromAddress, sendEmail } from '@/lib/email-server'
import { fetchEstimateData, toPricingInput } from '@/lib/estimate-data'
import { priceEstimate } from '@/lib/pricing'
import { fetchProject, isOpen } from '@/lib/project'
import { buildProjectProposalSnapshot, buildProposalSnapshot, fetchProposalParts, needsParts, resolveShow, type ProposalSnapshot } from '@/lib/proposal'
import { buildProposalEmail, parseAddresses } from '@/lib/proposal-email'
import { renderProposalPdf } from '@/lib/proposal-pdf'

type Db = SupabaseClient<Database>

export type EmailResult = { ok: true; to: string } | { ok: false; message: string }

// The date printed on the proposal is the sender's. Trusted only if it is YYYY-MM-DD and within a day of today in
// Arizona; otherwise today in Arizona (the server's own clock is UTC).
function proposalDate(sent: string | undefined): string {
  const server = phoenixToday()
  const ok = !!sent && /^\d{4}-\d{2}-\d{2}$/.test(sent) && Math.abs(Date.parse(sent) - Date.parse(server)) <= 86_400_000
  return ok ? sent : server
}

export type SendResult = { ok: true; url: string } | { ok: false; message: string } | { ok: false; needsConfirm: number }

// Prices the current version with the caller's own session, freezes what the customer may see, and sends it.
export async function sendProposalCore(db: Db, estimateId: string, opts?: { confirmWarnings?: boolean; today?: string }): Promise<SendResult> {
  const d = await fetchEstimateData(db, estimateId)
  if (d.version.locked_at) return { ok: false, message: 'This version is locked. Revise this estimate to send a proposal.' }
  const base = new Set(d.sections.filter((s) => !s.is_alternate).map((s) => s.id))
  if (!d.lines.some((l) => base.has(l.section_id))) return { ok: false, message: 'Add at least one line before sending a proposal.' }

  const { sections, settings } = toPricingInput(d)
  const totals = priceEstimate(sections, settings)
  const warnings = totals.warnings.zeroCost + totals.warnings.missingRate
  if (warnings > 0 && !opts?.confirmWarnings) return { ok: false, needsConfirm: warnings }

  // Ruling R7: the wording, display level and switches come from the saved proposal row.
  const [proposal, company] = await Promise.all([
    db.from('proposals').select('price_display, options, scope, inclusions, exclusions, terms').eq('version_id', d.version.id).maybeSingle(),
    db.from('company_settings').select('company_name, address, phone, email').single(),
  ])
  if (proposal.error || company.error) return { ok: false, message: 'Could not load the proposal.' }
  if (!proposal.data) return { ok: false, message: 'Open the Proposal tab to set up the proposal first.' }
  const p = proposal.data
  const c = company.data
  let parts
  try {
    parts = needsParts(resolveShow(p.price_display, p.options)) ? await fetchProposalParts(db, d.version.id) : {}
  } catch {
    return { ok: false, message: 'Could not load the proposal.' }
  }
  const snapshot = buildProposalSnapshot(d, totals,
    { priceDisplay: p.price_display, options: p.options, scope: p.scope, inclusions: p.inclusions, exclusions: p.exclusions, terms: p.terms },
    { name: c.company_name, address: c.address, phone: c.phone, email: c.email }, proposalDate(opts?.today), parts)

  const value = await db.from('estimates').update({ value_cents: totals.selected.sellCents }).eq('id', estimateId).select('id')
  if (value.error || !value.data.length) return { ok: false, message: 'Could not update the estimate. Nothing was sent.' }
  const token = randomBytes(32).toString('base64url') // 256 bits; compared only in the database
  const { error } = await db.rpc('publish_proposal', { p_version_id: d.version.id, p_token: token, p_snapshot: snapshot as unknown as Json })
  if (error) {
    return { ok: false, message: error.message === 'cannot publish a locked version'
      ? 'This version is locked. Revise this estimate to send a proposal.' : 'Could not send the proposal.' }
  }
  return { ok: true, url: `${process.env.NEXT_PUBLIC_SITE_URL}/p/${token}` }
}

// The database's refusals of a project send, in words (the Accept project dialog words the same ones).
const PROJECT_REFUSALS: Record<string, string> = {
  'cannot publish a locked version': 'This version is locked. Revise the project to send a new proposal.',
  'project not found': 'This project no longer exists.',
  'project has no open phase': 'Add a phase before sending a proposal.',
  "phases do not match the project's open phases": 'A phase changed while you were sending. Reload and try again.',
  'a phase has a different customer from the project': 'A phase has a different customer from the project. Set it to match first.',
}

// sendProposalCore for a whole project: every open phase priced with the caller's own session, one link on the project's version.
export async function sendProjectProposalCore(db: Db, projectId: string, opts?: { confirmWarnings?: boolean; today?: string }): Promise<SendResult> {
  const [d, project] = await Promise.all([fetchEstimateData(db, projectId), fetchProject(db, projectId)])
  if (d.version.locked_at) return { ok: false, message: PROJECT_REFUSALS['cannot publish a locked version'] }
  const open = project.phases.filter((p) => isOpen(p.status)).sort((a, b) => a.phase_no - b.phase_no)
  if (!open.length) return { ok: false, message: 'Add a phase before sending a proposal.' }
  const phases = await Promise.all(open.map((p) => fetchEstimateData(db, p.id)))
  for (const ph of phases) {
    const base = new Set(ph.sections.filter((s) => !s.is_alternate).map((s) => s.id))
    if (!ph.lines.some((l) => base.has(l.section_id))) return { ok: false, message: `Phase ${ph.estimate.phase_no} has no lines. Add a line or mark it Declined.` }
  }
  const priced = phases.map((data) => { const { sections, settings } = toPricingInput(data); return { data, totals: priceEstimate(sections, settings) } })
  const warnings = priced.reduce((n, x) => n + x.totals.warnings.zeroCost + x.totals.warnings.missingRate, 0)
  if (warnings > 0 && !opts?.confirmWarnings) return { ok: false, needsConfirm: warnings }

  // Ruling R7: the wording, display level and switches come from the project version's saved proposal row.
  const [proposal, company] = await Promise.all([
    db.from('proposals').select('price_display, options, scope, inclusions, exclusions, terms').eq('version_id', d.version.id).maybeSingle(),
    db.from('company_settings').select('company_name, address, phone, email').single(),
  ])
  if (proposal.error || company.error) return { ok: false, message: 'Could not load the proposal.' }
  if (!proposal.data) return { ok: false, message: 'Open the Proposal tab to set up the proposal first.' }
  const p = proposal.data
  const c = company.data
  let withParts
  try {
    const partNumbers = needsParts(resolveShow(p.price_display, p.options))
    withParts = await Promise.all(priced.map(async (x) => ({ ...x, parts: partNumbers ? await fetchProposalParts(db, x.data.version.id) : {} })))
  } catch {
    return { ok: false, message: 'Could not load the proposal.' }
  }
  const snapshot = buildProjectProposalSnapshot(d, withParts,
    { priceDisplay: p.price_display, options: p.options, scope: p.scope, inclusions: p.inclusions, exclusions: p.exclusions, terms: p.terms },
    { name: c.company_name, address: c.address, phone: c.phone, email: c.email }, proposalDate(opts?.today))

  // A phase locked earlier (sent on its own) keeps the value it was sent with.
  for (const x of priced.filter((x) => !x.data.version.locked_at)) {
    const value = await db.from('estimates').update({ value_cents: x.totals.selected.sellCents }).eq('id', x.data.estimate.id).select('id')
    if (value.error || !value.data.length) return { ok: false, message: 'Could not update a phase. Nothing was sent.' }
  }
  const token = randomBytes(32).toString('base64url') // 256 bits; compared only in the database
  const { error } = await db.rpc('publish_project_proposal',
    { p_project_id: projectId, p_phase_ids: open.map((x) => x.id), p_token: token, p_snapshot: snapshot as unknown as Json })
  if (error) return { ok: false, message: PROJECT_REFUSALS[error.message] ?? 'Could not send the proposal.' }
  return { ok: true, url: `${process.env.NEXT_PUBLIC_SITE_URL}/p/${token}` }
}

// Emails the proposal already published on the estimate's current version (Lock and download or the Email proposal button
// publishes it first): the same PDF as Download PDF attached, and the link to review and sign. Logged either way.
export async function emailProposalCore(db: Db, me: string, estimateId: string, input: { to: string; cc: string; message: string }): Promise<EmailResult> {
  if (!emailConfigured()) return { ok: false, message: 'Email isn’t set up yet. Use Copy link.' }
  const to = parseAddresses(input.to)
  if (!to.ok) return { ok: false, message: `${to.bad} is not an email address.` }
  if (to.list.length !== 1) return { ok: false, message: 'Enter one To address; put others in CC.' }
  const cc = parseAddresses(input.cc)
  if (!cc.ok) return { ok: false, message: `${cc.bad} is not an email address.` }
  if (cc.list.length > 10) return { ok: false, message: 'At most 10 CC addresses.' }
  if (input.message.length > 4000) return { ok: false, message: 'The message is too long (4,000 characters at most).' }

  const est = await db.from('estimates').select('id, title, status, is_project, change_order_job_id, current_version_id').eq('id', estimateId).maybeSingle()
  if (est.error || !est.data) return { ok: false, message: 'Could not load the estimate.' }
  const e = est.data
  if (e.is_project) return { ok: false, message: 'A project proposal can’t be emailed from LVE yet. Use Copy link.' }
  if (e.status !== 'sent' && e.status !== 'viewed') return { ok: false, message: 'Only a sent proposal that is still open can be emailed.' }
  const prop = await db.from('proposals').select('token, sent_at, snapshot').eq('version_id', e.current_version_id!).maybeSingle()
  if (prop.error || !prop.data?.token || !prop.data.sent_at || !prop.data.snapshot) return { ok: false, message: 'Create the link first.' }
  const snapshot = prop.data.snapshot as unknown as ProposalSnapshot

  const [user, profile] = await Promise.all([db.auth.getUser(), db.from('profiles').select('full_name').eq('id', me).single()])
  const estimatorEmail = user.data.user?.email ?? null
  let pdf: Buffer
  try {
    pdf = await renderProposalPdf(snapshot)
  } catch {
    return { ok: false, message: 'Could not make the PDF. Nothing was sent.' }
  }
  const msg = buildProposalEmail({
    title: e.title, number: snapshot.number, isChangeOrder: !!e.change_order_job_id, message: input.message,
    signUrl: `${process.env.NEXT_PUBLIC_SITE_URL}/p/${prop.data.token}`,
    estimatorName: profile.data?.full_name ?? '', estimatorEmail, fromAddress: emailFromAddress(),
    to: to.list, cc: cc.list,
    pdf: { filename: `Proposal ${snapshot.number.replace(/[^\w .-]/g, '')}.pdf`, base64: pdf.toString('base64') },
  })
  let providerId: string | null = null
  let error: string | null = null
  try {
    providerId = (await sendEmail(msg)).id
  } catch (err) {
    error = (err instanceof Error ? err.message : String(err)).slice(0, 2000)
  }
  const log = await db.from('proposal_emails').insert({
    estimate_id: e.id, version_id: e.current_version_id!, kind: 'sent', to_email: to.list[0], cc: cc.list,
    subject: msg.subject, sent_by: me, provider_id: providerId, error,
  })
  if (error) return { ok: false, message: `The email was not sent: ${error}` }
  // sent even if only the log line failed (then no reminders go out for it)
  if (log.error) console.error('proposal_emails log failed', log.error.message)
  return { ok: true, to: to.list[0] }
}
