import { AllJobsGantt } from '@/components/schedule/all-jobs-gantt'
import { ScheduleBoard } from '@/components/schedule/schedule-board'

export default async function FieldSchedulePage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  return (await searchParams).view === 'gantt' ? <AllJobsGantt jobHrefPrefix="/field/jobs" /> : <ScheduleBoard jobHrefPrefix="/field/jobs" />
}
