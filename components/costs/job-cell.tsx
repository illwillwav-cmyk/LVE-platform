// Office only: the job link every /costs table starts its row with.
import { cn } from 'cn'
import Link from 'next/link'
import { TBL_CELL, TOUCH } from '@/components/ui/studio-page'
import { MonoId } from '@/components/ui/status-chip'
import { jobLabel } from '@/lib/job-common'
import type { JobListRow } from '@/lib/jobs'

export function JobCell({ job }: { job: JobListRow }) {
  return (
    // Sticks on the left, so the job stays in view while a phone scrolls the table sideways.
    <td className={cn(TBL_CELL, 'sticky left-0 bg-surface')}>
      <Link className={`inline-flex items-center rounded-md align-middle hover:opacity-80 ${TOUCH}`} href={`/jobs/${job.id}?tab=costs`}><MonoId>{jobLabel(job.job_number, job.phase_no)}</MonoId></Link>
      <span className="ml-2 break-words text-ink">{job.title}</span>
    </td>
  )
}

