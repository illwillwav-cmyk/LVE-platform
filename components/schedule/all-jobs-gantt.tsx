'use client'
// /schedule?view=gantt: one row per active job, the latest projected finish first. Office and supervisors; no money.
import { useQuery } from '@tanstack/react-query'
import { Calendar, SquareChartGantt } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { GanttChart, type ChartRow } from '@/components/gantt/gantt-chart'
import { LoadError } from '@/components/load-error'
import { buttonVariants } from '@/components/ui/button'
import { PageHead } from '@/components/ui/studio-page'
import { phoenixToday } from '@/lib/az-clock'
import { allJobsGanttKey, fetchAllJobsGantt, projectionText } from '@/lib/gantt'
import { jobLabel } from '@/lib/job-common'
import { createClient } from '@/lib/supabase/client'

export function AllJobsGantt({ jobHrefPrefix }: { jobHrefPrefix: '/jobs' | '/field/jobs' }) {
  const router = useRouter()
  const today = phoenixToday()
  const data = useQuery({ queryKey: [...allJobsGanttKey, today], queryFn: () => fetchAllJobsGantt(createClient(), today), refetchInterval: 60_000 })
  const rows: ChartRow[] = (data.data ?? []).map(({ id, job_number, phase_no, title, job }) => {
    const p = job.projection
    return {
      id, label: `${jobLabel(job_number, phase_no)} · ${title}`, status: `${job.percent ?? 0}% · ${projectionText(p)}`,
      late: p.kind === 'projected' && p.lateDays > 0,
      plannedStart: job.plannedStart, plannedEnd: job.plannedEnd,
      actual: job.actualStart && job.actualEnd ? [[job.actualStart, job.actualEnd]] : [],
      projectedEnd: p.kind === 'projected' ? p.end : null,
      onOpen: () => router.push(`${jobHrefPrefix}/${id}?tab=plan`),
    }
  })
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <PageHead
        eyebrow={<><SquareChartGantt className="size-3.5" aria-hidden />Schedule</>}
        title="All jobs Gantt"
        meta="Active jobs, the latest projected finish first. Red runs past its target. Open a job to see its milestones."
        actions={
          <Link href={jobHrefPrefix === '/jobs' ? '/schedule' : '/field/schedule'} className={buttonVariants({ variant: 'outline', className: 'h-11 lg:h-9' })}>
            <Calendar className="mr-1 h-4 w-4" />Calendar
          </Link>
        }
      />
      {data.isError ? <LoadError what="the Gantt" onRetry={() => data.refetch()} />
        : !data.data ? <p className="text-ink-muted">Loading…</p>
        : <GanttChart rows={rows} label="All jobs Gantt" empty="No active jobs." />}
    </div>
  )
}
