// Crew-safe: where one version of a guide stands, in words its author reads.
import type { GuideRevision } from '@/lib/guides'

export function statusText(r: Pick<GuideRevision, 'status' | 'decided_by_name' | 'decision_note'>): string {
  switch (r.status) {
    case 'draft': return 'Draft: only you can see it'
    case 'sent_back': return `Sent back by ${r.decided_by_name}: ${r.decision_note}`
    case 'submitted': return 'Waiting for approval'
    case 'declined': return `Declined: ${r.decision_note}`
    case 'published': return 'Published'
    case 'superseded': return 'An older version'
  }
}

export function StatusBanner({ revision }: { revision: GuideRevision }) {
  return (
    <p role="status" className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 break-words whitespace-pre-wrap dark:bg-amber-950">
      {statusText(revision)}
    </p>
  )
}
