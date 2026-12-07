'use client'

import { use } from 'react'
import { StudioPage } from '@/components/ui/studio-page'
import { JobWalkEditor } from '@/components/walk/job-walk-editor'

export default function OfficeJobWalkDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  return (
    <StudioPage>
      <JobWalkEditor walkId={id} basePath="/walks" canConvert />
    </StudioPage>
  )
}
