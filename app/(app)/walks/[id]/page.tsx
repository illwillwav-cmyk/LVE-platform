'use client'

import { use } from 'react'
import { JobWalkEditor } from '@/components/walk/job-walk-editor'

export default function OfficeJobWalkDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  return <JobWalkEditor walkId={id} basePath="/walks" canConvert />
}
