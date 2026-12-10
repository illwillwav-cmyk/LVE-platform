'use client'

import { use } from 'react'
import { ReportPage } from '@/components/meetings/report-page'
import { StudioPage } from '@/components/ui/studio-page'

export default function OfficeMeetingReportPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  return <StudioPage><ReportPage base="/meetings" id={id} /></StudioPage>
}
