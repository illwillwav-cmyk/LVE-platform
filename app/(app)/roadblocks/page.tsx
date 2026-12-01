'use client'

import { Suspense } from 'react'
import { Roadblocks } from '@/components/roadblock/roadblock-list'

const officeJobRoadblocks = (jobId: string) => `/jobs/${jobId}?tab=roadblocks`

// Every roadblock on every job with the material requests: open ones first. The filter lives in ?kind=&status=&job=.
export default function RoadblocksPage() {
  return (
    <div className="flex flex-col gap-3 text-sm">
      <h1 className="text-xl font-semibold">Roadblocks</h1>
      {/* The filter is read from the query string, which a prerendered page only has in the browser. */}
      <Suspense fallback={<p className="text-muted-foreground">Loading…</p>}>
        <Roadblocks office jobHref={officeJobRoadblocks} />
      </Suspense>
    </div>
  )
}
