'use client'

import { Suspense } from 'react'
import { Roadblocks } from '@/components/roadblock/roadblock-list'
import { LargeTitle } from '@/components/tech/ui/large-title'

const fieldJobHref = (jobId: string) => `/field/jobs/${jobId}`

// A supervisor's roadblocks on every active job: they resolve problems; material is ordered by the office.
export default function FieldRoadblocksPage() {
  return (
    <div className="flex flex-col gap-3 text-base">
      <LargeTitle title="Roadblocks" />
      <Suspense fallback={<p className="text-ink-muted">Loading…</p>}>
        <Roadblocks office={false} jobHref={fieldJobHref} phone />
      </Suspense>
    </div>
  )
}
