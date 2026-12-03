import { AllJobsGantt } from '@/components/schedule/all-jobs-gantt'
import { ScheduleBoard } from '@/components/schedule/schedule-board'

export default async function OfficeSchedulePage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  return (await searchParams).view === 'gantt' ? <AllJobsGantt jobHrefPrefix="/jobs" /> : <ScheduleBoard jobHrefPrefix="/jobs" />
}
