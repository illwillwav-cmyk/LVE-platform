'use client'
// Office only: reads jobber_jobs (lib/jobber-jobs.ts). Never import this from anything reachable from /my.

import { useId } from 'react'
import { jobberJobOption, siteJobsFirst, type UnlinkedJobberJob } from '@/lib/jobber-jobs'

type PickerProps = {
  propertyId?: string | null
  value: string | null
  onChange: (job: UnlinkedJobberJob | null) => void
}

// The box itself, for a caller that loads the jobs itself (the Accept dialog: a query created while it renders would
// notify the estimate editor). jobs: undefined while loading; failed: the load failed.
export function JobberJobSelect({ jobs: loaded, failed = false, propertyId, value, onChange }: PickerProps & { jobs: UnlinkedJobberJob[] | undefined; failed?: boolean }) {
  const id = useId()
  const jobs = siteJobsFirst(loaded ?? [], propertyId)
  return (
    <div className="flex flex-col gap-1 text-sm">
      <label htmlFor={id} className="font-medium">Jobber job</label>
      <select id={id} className="h-8 w-full rounded-md border bg-background px-2" value={value ?? ''} disabled={!loaded}
        onChange={(e) => onChange(jobs.find((j) => j.jobber_id === e.target.value) ?? null)}>
        <option value="">{failed ? 'Couldn’t load Jobber jobs' : !loaded ? 'Loading…' : jobs.length ? 'None' : 'No unlinked Jobber jobs for this customer'}</option>
        {jobs.map((j) => <option key={j.jobber_id} value={j.jobber_id}>{jobberJobOption(j)}</option>)}
      </select>
      <p className="text-xs text-muted-foreground">Picking one gives this job the Jobber job’s number.</p>
    </div>
  )
}
