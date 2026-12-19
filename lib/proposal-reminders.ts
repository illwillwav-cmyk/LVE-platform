// Server only: the daily follow-up run (netlify/functions/proposal-reminders.mts, 8 am Arizona). Uses the secret-key
// client it is given. Relative imports only: the Netlify function bundles this file.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from './database.types'
import type { SendEmail } from './email-server'
import { buildProposalEmail, reminderDue } from './proposal-email'

type Db = SupabaseClient<Database>

export interface ReminderCandidate {
  versionId: string
  estimate: { id: string; title: string; status: string; current_version_id: string | null; reminders_on: boolean; change_order_job_id: string | null }
  signed: boolean
  emails: { kind: string; to_email: string; cc: string[]; sent_by: string | null; sent_at: string; error: string | null }[]
}

// Which emailed proposals get a follow-up today, and which one (1 or 2). Stops once signed, accepted, declined,
// expired or revised (a newer version is current), or when the estimator turned follow-ups off.
export function remindersToSend(cands: ReminderCandidate[], now: Date): { cand: ReminderCandidate; n: 1 | 2; first: ReminderCandidate['emails'][number] }[] {
  const out = []
  for (const c of cands) {
    const e = c.estimate
    if (c.signed || !e.reminders_on || e.current_version_id !== c.versionId || (e.status !== 'sent' && e.status !== 'viewed')) continue
    const sent = c.emails.filter((m) => m.kind === 'sent' && !m.error).sort((a, b) => a.sent_at.localeCompare(b.sent_at))
    if (!sent.length) continue
    const n = reminderDue(sent[0].sent_at, c.emails.filter((m) => m.kind === 'reminder' && !m.error).length, now)
    if (n) out.push({ cand: c, n, first: sent[sent.length - 1] })   // to whoever the latest send went to
  }
  return out
}

// Reads the last 30 days of emails, sends what is due, logs each one and rings the estimator's bell.
export async function runProposalReminders(db: Db, send: SendEmail, opts: { now: Date; siteUrl: string; fromAddress: string }) {
  const since = new Date(opts.now.getTime() - 30 * 86_400_000).toISOString()
  const emails = await db.from('proposal_emails').select('estimate_id, version_id, kind, to_email, cc, sent_by, sent_at, error').gte('sent_at', since)
  if (emails.error) throw emails.error
  const versionIds = [...new Set(emails.data.map((m) => m.version_id))]
  if (!versionIds.length) return { sent: 0, failed: 0 }
  const [ests, props, sigs, trash] = await Promise.all([
    db.from('estimates').select('id, title, status, current_version_id, reminders_on, change_order_job_id, customer_id, property_id, parent_estimate_id').in('id', [...new Set(emails.data.map((m) => m.estimate_id))]),
    db.from('proposals').select('id, version_id, token, snapshot->number').in('version_id', versionIds),
    db.from('proposal_signatures').select('proposal:proposals!inner(version_id)').in('proposal.version_id', versionIds),
    db.rpc('trash_list'),   // the secret key skips the row rules, so a hidden estimate must be dropped here
  ])
  if (ests.error) throw ests.error
  if (props.error) throw props.error
  if (sigs.error) throw sigs.error
  if (trash.error) throw trash.error
  const trashed = new Set(trash.data.map((t) => `${t.kind}:${t.record_id}`))
  // as estimates_select hides it: in the Trash, or under a customer, site, project or (a CO's) job that is
  const hidden = (e: (typeof ests.data)[number]) =>
    [['estimate', e.id], ['customer', e.customer_id], ['site', e.property_id], ['estimate', e.parent_estimate_id], ['job', e.change_order_job_id]]
      .some(([k, id]) => id && trashed.has(`${k}:${id}`))
  const signed = new Set(sigs.data.map((s) => s.proposal.version_id))
  const estById = new Map(ests.data.filter((e) => !hidden(e)).map((e) => [e.id, e]))
  const cands: ReminderCandidate[] = versionIds.flatMap((v) => {
    const mine = emails.data.filter((m) => m.version_id === v)
    const estimate = estById.get(mine[0].estimate_id)
    return estimate ? [{ versionId: v, estimate, signed: signed.has(v), emails: mine }] : []
  })
  const names = await db.from('profiles').select('id, full_name')
  if (names.error) throw names.error
  let sent = 0, failed = 0
  for (const { cand, n, first } of remindersToSend(cands, opts.now)) {
    const prop = props.data.find((p) => p.version_id === cand.versionId)
    if (!prop?.token) continue
    const estimator = names.data.find((p) => p.id === first.sent_by)?.full_name ?? ''
    const who = first.sent_by ? await db.auth.admin.getUserById(first.sent_by) : null
    const msg = buildProposalEmail({
      title: cand.estimate.title, number: String(prop.number ?? ''), isChangeOrder: !!cand.estimate.change_order_job_id,
      message: '', signUrl: `${opts.siteUrl}/p/${prop.token}`, estimatorName: estimator,
      estimatorEmail: who?.data.user?.email ?? null, fromAddress: opts.fromAddress, to: [first.to_email], cc: first.cc, reminderNo: n,
    })
    let providerId: string | null = null, error: string | null = null
    try {
      providerId = (await send(msg)).id
      sent++
    } catch (err) {
      error = (err instanceof Error ? err.message : String(err)).slice(0, 2000)
      failed++
    }
    const log = await db.from('proposal_emails').insert({
      estimate_id: cand.estimate.id, version_id: cand.versionId, kind: 'reminder', to_email: first.to_email, cc: first.cc,
      subject: msg.subject, sent_by: first.sent_by, provider_id: providerId, error,
    }).select('id').single()
    // the bell: only for a follow-up that actually went out
    if (!error && !log.error && first.sent_by) {
      await db.from('notifications').insert({ recipient_id: first.sent_by, kind: 'proposal_reminder', proposal_email_id: log.data.id })
    }
  }
  return { sent, failed }
}
