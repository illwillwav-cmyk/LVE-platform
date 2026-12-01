import Link from 'next/link'
import { requestBadge, shortDay } from '@/components/tech/my-requests'
import { jobLabel } from '@/lib/job-common'
import { requestStatusLabel, type MyRequestRow } from '@/lib/material-requests'
import type { MyRoadblockRow } from '@/lib/roadblocks'

const JobLink = ({ job }: { job: MyRequestRow['job'] }) => job
  ? <Link href={`/my/jobs/${job.id}`} className="flex min-h-11 items-center self-start font-mono underline">{jobLabel(job.job_number, job.phase_no)}</Link>
  : <p className="text-muted-foreground">a job you are no longer on</p>

// The tech's own problem reports, then their requests, on every job, each with what the office did. No price: the
// rows have none. No photos: they are on the job.
export function MyRequestList({ rows, problems = [] }: { rows: MyRequestRow[]; problems?: MyRoadblockRow[] }) {
  if (rows.length === 0 && problems.length === 0) return <p className="text-muted-foreground">No roadblocks.</p>
  return (
    <ul className="flex flex-col">
      {problems.map((r) => (
        <li key={r.id} className="flex flex-col gap-1 border-b py-2">
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="min-w-0 font-medium break-words">{r.reason}</span>
            <span className={`rounded-full px-2 ${r.status === 'open' ? 'bg-red-100 text-red-900' : 'bg-green-100 text-green-900'}`}>
              {r.status === 'open' ? 'Open' : 'Resolved'}
            </span>
          </p>
          {r.status === 'resolved' && <p className="break-words">Resolved by {r.resolved_by_name}: {r.resolution_note}</p>}
          <JobLink job={r.job} />
        </li>
      ))}
      {rows.map((r) => (
        <li key={r.id} className="flex flex-col gap-1 border-b py-2">
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="min-w-0 font-medium break-words">{r.description}</span>
            <span className="whitespace-nowrap">{r.quantity} {r.unit}</span>
            <span className={`rounded-full px-2 ${requestBadge[r.status]}`}>{requestStatusLabel[r.status]}</span>
          </p>
          {r.status_note && <p className="break-words">{requestStatusLabel[r.status]}: {r.status_note}</p>}
          <JobLink job={r.job} />
          {r.needed_by && <p className="text-muted-foreground">needed by {shortDay(r.needed_by)}</p>}
        </li>
      ))}
    </ul>
  )
}
