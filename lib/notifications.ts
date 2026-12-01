// Crew-safe: the bell. A notice row holds a kind, a status code and links, never words; the sentence is written here
// only from the rows it links to, read under the reader's own row-level security. Never imports a money module.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from './database.types'
import { reviewReasonLabel, reviewStatusLabel, type GuideReview } from './guides'
import { jobLabel } from './job-common'
import { requestStatusLabel, type RequestStatus } from './material-requests'

export type Notification = Database['public']['Tables']['notifications']['Row']
export const unreadKey = ['notifications', 'unread'] as const
export const notificationsKey = ['notifications', 'list'] as const
export type NoticeRow = Notification & {
  job: { id: string; job_number: number; phase_no: number | null } | null
  roadblock: { reason: string; task: { title: string } | null } | null
  request: { description: string; status_note: string } | null
  revision: { title: string; decision_note: string } | null
  review: Pick<GuideReview, 'reason' | 'reply' | 'status'> | null
}

export async function fetchUnreadCount(db: SupabaseClient<Database>): Promise<number> {
  const { data, error } = await db.rpc('unread_notification_count')
  if (error) throw error
  return data
}

// Newest first, not my own actions. Older leads notices than me are already cut by notifications_select, and
// notification_reads shows a reader only their own marks, so `reads` is non-empty exactly when I read it.
export async function fetchNotices(db: SupabaseClient<Database>, limit = 50): Promise<(NoticeRow & { read: boolean })[]> {
  const me = (await db.auth.getClaims()).data?.claims.sub ?? ''
  const { data, error } = await db.from('notifications')
    .select('*, job:jobs(id, job_number, phase_no), roadblock:roadblocks(reason, task:tasks(title)), request:material_requests(description, status_note), revision:guide_revisions(title, decision_note), review:guide_reviews(reason, reply, status), reads:notification_reads(user_id)')
    .neq('actor_id', me).order('created_at', { ascending: false }).order('id').limit(limit)
  if (error) throw error
  return data.map(({ reads, ...n }) => ({ ...n, read: reads.length > 0 }))
}

export async function markRead(db: SupabaseClient<Database>, ids: string[] | null): Promise<void> {
  const { error } = await db.rpc('mark_notifications_read', { p_ids: ids ?? undefined })
  if (error) throw error
}

export type Area = 'office' | 'field' | 'tech'

const gone = { text: 'No longer available', href: null }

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
  if (!n.job) return gone
  const job = jobLabel(n.job.job_number, n.job.phase_no)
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
