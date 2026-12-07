'use client'

import { Suspense } from 'react'
import { Roadblocks } from '@/components/roadblock/roadblock-list'
import { PageHead, StudioPage } from '@/components/ui/studio-page'

const officeJobRoadblocks = (jobId: string) => `/jobs/${jobId}?tab=roadblocks`

// Every roadblock on every job with the material requests: open ones first. The filter lives in ?kind=&status=&job=.
export default function RoadblocksPage() {
  return (
    <StudioPage className="text-sm max-sm:text-base">
      <PageHead eyebrow="Problems and material from the crews" title="From the field" />
      {/* The filter is read from the query string, which a prerendered page only has in the browser. */}
      <Suspense fallback={<p className="text-ink-muted">Loading…</p>}>
        <Roadblocks office jobHref={officeJobRoadblocks} />
      </Suspense>
    </StudioPage>
  )
}
