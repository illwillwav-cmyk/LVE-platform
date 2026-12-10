'use client'

import { use } from 'react'
import { JobWalkEditor } from '@/components/walk/job-walk-editor'
import { useViewAs } from '@/components/view-as/context'

// A walk assigned to this tech (row-level security shows no other): the full walk, no booking, assigning or convert.
// Viewing as a tech (office): read only.
export default function MyJobWalkPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const viewAs = useViewAs()
  return (
    <fieldset disabled={!!viewAs} className="mx-auto w-full max-w-3xl min-w-0">
      <JobWalkEditor walkId={id} basePath="/my/walks" canConvert={false} />
    </fieldset>
  )
}
