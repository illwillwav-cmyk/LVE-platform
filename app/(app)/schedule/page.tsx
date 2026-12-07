import { AllJobsGantt } from '@/components/schedule/all-jobs-gantt'
import { ScheduleBoard } from '@/components/schedule/schedule-board'
import { StudioPage } from '@/components/ui/studio-page'

export default async function OfficeSchedulePage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  return (
    <StudioPage>
      {(await searchParams).view === 'gantt' ? <AllJobsGantt jobHrefPrefix="/jobs" /> : <ScheduleBoard jobHrefPrefix="/jobs" />}
    </StudioPage>
  )
}
