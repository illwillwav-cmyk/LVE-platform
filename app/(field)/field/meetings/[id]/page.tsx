'use client'

import { use } from 'react'
import { ReportPage } from '@/components/meetings/report-page'

export default function FieldMeetingReportPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  return <ReportPage base="/field/meetings" id={id} />
}
