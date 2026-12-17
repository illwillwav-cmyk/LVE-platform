// Crew-safe: the bell. A notice row holds a kind, a status code and links, never words; the sentence is written here
// only from the rows it links to, read under the reader's own row-level security. Never imports a money module.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from './database.types'
import { reportName } from './action-items'
import { reviewReasonLabel, reviewStatusLabel, type GuideReview } from './guides'
import { jobLabel } from './job-common'
import { requestStatusLabel, type RequestStatus } from './material-requests'
import { deviceFromCode } from './vault'

export type Notification = Database['public']['Tables']['notifications']['Row']
export const unreadKey = ['notifications', 'unread'] as const
export const notificationsKey = ['notifications', 'list'] as const
export type NoticeRow = Notification & {
  job: { id: string; job_number: number; phase_no: number | null } | null
  roadblock: { reason: string; task: { title: string } | null } | null
  request: { description: string; status_note: string } | null
  revision: { title: string; decision_note: string } | null
  review: Pick<GuideReview, 'reason' | 'reply' | 'status'> | null
  // office-only (RLS): a tech or supervisor reads null here and is never sent such a notice
  signature?: { signer_name: string; proposal_number: string; proposal: { version: { estimate_id: string } | null } | null } | null
  // office-only (RLS), like signature
  followUp?: { estimate_id: string; to_email: string; estimate: { title: string } | null } | null
  // office-only (RLS), like signature
  rfi?: { id: string; number: string | null; answered_name: string | null } | null
  // the assignee reads their own walk (RLS); null once they are taken off it
  walk?: { id: string; title: string; site_address: string; customer_name: string } | null
  // an owner reads their own item (RLS); report is office/supervisor-only, so a tech reads null there
  actionItem?: { id: string; title: string; report_id: string; report: { report: string } | null } | null
}

// The columns and linked rows a notice line is written from; the sender reads the same set.
export const noticeSelect = '*, job:jobs(id, job_number, phase_no), roadblock:roadblocks(reason, task:tasks(title)), request:material_requests(description, status_note), revision:guide_revisions(title, decision_note), review:guide_reviews(reason, reply, status), signature:proposal_signatures(signer_name, proposal_number, proposal:proposals(version:estimate_versions(estimate_id))), followUp:proposal_emails(estimate_id, to_email, estimate:estimates(title)), rfi:rfis(id, number, answered_name), walk:job_walks(id, title, site_address, customer_name), actionItem:meeting_action_items(id, title, report_id, report:meeting_reports(report))'

export async function fetchUnreadCount(db: SupabaseClient<Database>): Promise<number> {
  const { data, error } = await db.rpc('unread_notification_count')
  if (error) throw error
  return data
}

// Newest first, not my own actions (a customer's signature has no actor, so it is never mine). Older leads notices than me are already cut by notifications_select, and
// notification_reads shows a reader only their own marks, so `reads` is non-empty exactly when I read it.
export async function fetchNotices(db: SupabaseClient<Database>, limit = 50): Promise<(NoticeRow & { read: boolean })[]> {
  const me = (await db.auth.getClaims()).data?.claims.sub ?? ''
  const { data, error } = await db.from('notifications')
    .select(`${noticeSelect}, reads:notification_reads(user_id)`)
    .or(`actor_id.is.null,actor_id.neq.${me}`).order('created_at', { ascending: false }).order('id').limit(limit)
  if (error) throw error
  return data.map(({ reads, ...n }) => ({ ...n, read: reads.length > 0 }))
}

export async function markRead(db: SupabaseClient<Database>, ids: string[] | null): Promise<void> {
  const { error } = await db.rpc('mark_notifications_read', { p_ids: ids ?? undefined })
  if (error) throw error
}

export type Area = 'office' | 'field' | 'tech'

export const gone = { text: 'No longer available', href: null }

const decided: Record<string, string> = { published: 'was published', sent_back: 'was sent back', declined: 'was declined' }

export function noticeLine(n: NoticeRow, area: Area): { text: string; href: string | null } {
  if (n.kind === 'guide_submitted') {
    return n.revision ? { text: `${n.actor_name} sent a guide for approval: ${n.revision.title}`, href: '/guides/review' } : gone
  }
  if (n.kind === 'guide_decided') {
    if (!n.revision || !decided[n.detail]) return gone
    const published = n.detail === 'published'
    return { text: `Your guide ${n.revision.title} ${decided[n.detail]}${published ? '' : `: ${n.revision.decision_note}`}`,
      href: published ? `/guides/${n.guide_id}` : `/guides/edit/${n.guide_revision_id}` }
  }
  if (n.kind === 'guide_review_requested') {
    return n.review && n.revision
      ? { text: `${n.actor_name} asked for a review of ${n.revision.title}: ${reviewReasonLabel(n.review.reason)}`, href: '/guides/review' } : gone
  }
  if (n.kind === 'guide_review_closed') {
    return n.review && n.revision && n.review.status !== 'open'
      ? { text: `${n.actor_name} answered your review of ${n.revision.title} (${reviewStatusLabel[n.review.status]}): ${n.review.reply}`,
        href: `/guides/${n.guide_id}` } : gone
  }
  if (n.kind === 'proposal_signed') {
    const estimateId = n.signature?.proposal?.version?.estimate_id
    return n.signature && estimateId && area === 'office'
      ? { text: `Signed by customer: ${n.signature.signer_name} signed proposal ${n.signature.proposal_number}`, href: `/estimates/${estimateId}?accept=1` } : gone
  }
  if (n.kind === 'proposal_reminder') {
    return n.followUp && area === 'office'
      ? { text: `Follow-up emailed to ${n.followUp.to_email}: ${n.followUp.estimate?.title ?? 'proposal'}`, href: `/estimates/${n.followUp.estimate_id}?tab=proposal` } : gone
  }
  if (n.kind === 'rfi_answered') {
    return n.rfi && area === 'office'
      ? { text: `RFI answered: ${n.rfi.number ?? 'an RFI'} answered by ${n.rfi.answered_name || 'The customer'}`, href: `/rfis/${n.rfi.id}` } : gone
  }
  if (n.kind === 'vault_device_added') {
    return area === 'office'
      ? { text: `${n.actor_name || 'Someone'} set up Face ID / fingerprint for the vault on a new device: ${deviceFromCode(n.detail)}`, href: '/settings?tab=vault' }
      : gone
  }
  if (n.kind === 'action_item') {
    const a = n.actionItem
    if (!a) return gone
    return { text: a.report ? `New action item from ${reportName(a.report.report)}: ${a.title}` : `New action item: ${a.title}`,
      href: area === 'office' ? `/meetings/${a.report_id}` : area === 'field' ? `/field/meetings/${a.report_id}` : '/my' }
  }
  if (n.kind === 'walk_assigned') {
    if (!n.walk) return gone
    const base = area === 'office' ? '/walks' : area === 'field' ? '/field/walks' : '/my/walks'
    return { text: `${n.actor_name || 'The office'} assigned you a job walk: ${n.walk.site_address || n.walk.customer_name || n.walk.title || 'a site'}`,
      href: `${base}/${n.walk.id}` }
  }
  if (!n.job) return gone
  const job = jobLabel(n.job.job_number, n.job.phase_no)
  if (n.kind === 'call_assigned') {
    return { text: `${n.actor_name || 'The office'} put you on service call ${job}`,
      href: area === 'office' ? `/jobs/${n.job.id}` : `${area === 'field' ? '/field' : '/my'}/jobs/${n.job.id}` }
  }
  const href = area === 'office' ? `/jobs/${n.job.id}?tab=${n.kind === 'request_status' ? 'materials' : 'roadblocks'}`
    : `${area === 'field' ? '/field' : '/my'}/jobs/${n.job.id}#roadblocks`
  switch (n.kind) {
    case 'roadblock_raised':
      if (!n.roadblock) return gone
      return { text: `${n.actor_name} reported a roadblock on ${job}: ${n.roadblock.reason}${n.roadblock.task ? ` — blocks "${n.roadblock.task.title}"` : ''}`, href }
    case 'roadblock_resolved':
      if (!n.roadblock) return gone
      return { text: `${n.actor_name} resolved your roadblock on ${job}: ${n.roadblock.reason}`, href }
    case 'request_status': {
      const label = requestStatusLabel[n.detail as RequestStatus]
      if (!n.request || !label) return gone
      const why = n.detail === 'declined' && n.request.status_note ? `: ${n.request.status_note}` : ''
      return { text: `Your request for ${n.request.description} on ${job} is ${label}${why}`, href }
    }
    default:
      return gone
  }
}

export const unreadLabel = (n: number) => (n > 0 ? `Notifications, ${n} unread` : 'Notifications')
export const unreadBadge = (n: number) => (n <= 0 ? null : n > 9 ? '9+' : String(n))
