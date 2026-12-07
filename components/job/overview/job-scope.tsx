'use client'

import { CARD_BODY, StudioCard } from '@/components/ui/studio-page'
import type { JobData, JobEdit } from '@/lib/jobs'
import { JobField } from './job-fields'

// What the crew is there to do: both boxes are read by the crew, so prices warn.
export function JobScope({ data, uid, edit }: { data: JobData; uid: string; edit: (e: JobEdit) => void }) {
  const { job } = data
  const f = { job, uid, locked: job.status === 'cancelled', edit, crew: true, hint: 'Visible to the crew. Never put prices here.' }
  return (
    <StudioCard title="Scope">
      <div className={`${CARD_BODY} flex flex-col gap-3`}>
        <JobField {...f} name="scope_of_work" label="Scope of work"
          placeholder={job.estimate ? 'What the crew is there to do. Starts as the proposal’s scope of work.' : 'What the crew is there to do.'} />
        <JobField {...f} name="details" label="Details" />
      </div>
    </StudioCard>
  )
}
