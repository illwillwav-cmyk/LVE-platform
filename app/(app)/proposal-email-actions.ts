'use server'

import { viewingAsRefusal } from '@/lib/view-as'
import { ForbiddenError, requireOffice } from '@/lib/auth'
import { emailConfigured, emailFromAddress, sendEmail } from '@/lib/email-server'
import type { ProposalSnapshot } from '@/lib/proposal'
import { renderProposalPdf } from '@/lib/proposal-pdf'
import { buildProposalEmail, parseAddresses } from '@/lib/proposal-email'

export type EmailResult = { ok: true; to: string } | { ok: false; message: string }

// Emails the proposal already published on the estimate's current version (Lock and download or the Email proposal button
// publishes it first): the same PDF as Download PDF attached, and the link to review and sign. Logged either way.
export async function emailProposal(estimateId: string, input: { to: string; cc: string; message: string }): Promise<EmailResult> {
  const readOnly = await viewingAsRefusal()
  if (readOnly) return readOnly
  let db, me
  try {
    ({ supabase: db, userId: me } = await requireOffice())
  } catch (e) {
    if (e instanceof ForbiddenError) return { ok: false, message: 'Only office users can email proposals.' }
    throw e
  }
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

// Whether Email proposal shows. Office only; anyone else is told no.
export async function emailIsSetUp(): Promise<boolean> {
  try {
    await requireOffice()
  } catch {
    return false
  }
  return emailConfigured()
}
