// Office only: the job link every /costs table starts its row with.
import Link from 'next/link'
import { jobLabel } from '@/lib/job-common'
import type { JobListRow } from '@/lib/jobs'

export function JobCell({ job }: { job: JobListRow }) {
  return (
    <td className="py-1">
      <Link className="font-mono underline" href={`/jobs/${job.id}?tab=costs`}>{jobLabel(job.job_number, job.phase_no)}</Link>
      <span className="ml-2 break-words">{job.title}</span>
    </td>
  )
}

