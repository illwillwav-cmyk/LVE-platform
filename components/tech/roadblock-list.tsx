import { Thumb } from '@/components/job/field-log'
import { STATUS_EDGE } from '@/components/ui/status-chip'
import type { RoadblockWithPhotos } from '@/lib/roadblocks'
import { pinTone } from '@/lib/plans'

// The job's problem reports, everyone's (like notes): who, when, what, which task, photos, and what became of it.
// No price: the row has none.
export function RoadblockList({ rows }: { rows: RoadblockWithPhotos[] }) {
  const problems = rows.filter((r) => r.kind === 'problem')
  if (problems.length === 0) return null
  return (
    <ul className="flex flex-col gap-2" aria-label="Problems on this job">
      {problems.map((r) => (
        <li key={r.id} className={`flex flex-col gap-1 rounded-[14px] border border-line border-l-4 bg-surface px-4 py-3.5 shadow-card ${STATUS_EDGE[pinTone({ kind: 'problem', status: r.status })]}`}>
          <p className="flex flex-wrap gap-x-3 text-ink-muted">
            <span className="font-medium text-foreground">{r.author_name}</span>
            <span>{new Date(r.created_at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}</span>
            <span className={`rounded-full px-2 ${r.status === 'open' ? 'bg-red-100 text-red-900' : 'bg-green-100 text-green-900'}`}>
              {r.status === 'open' ? 'Open' : 'Resolved'}
            </span>
          </p>
          <p className="break-words whitespace-pre-wrap">{r.reason}</p>
          {r.task && <p className="break-words text-ink-muted">Blocks: {r.task.title}</p>}
          {r.status === 'resolved' && <p className="break-words">Resolved by {r.resolved_by_name}: {r.resolution_note}</p>}
          {r.photos.length > 0 && (
            <ul className="flex flex-wrap gap-2">
              {r.photos.map((p) => <li key={p.id}><Thumb photo={p} /></li>)}
            </ul>
          )}
        </li>
      ))}
    </ul>
  )
}
