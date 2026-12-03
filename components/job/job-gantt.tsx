'use client'
// Crew-safe: the job's Smart Gantt on the Plan tab (office edits targets; supervisors read). Hours only, no money.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { GanttChart, type ChartRow } from '@/components/gantt/gantt-chart'
import { LoadError } from '@/components/load-error'
import { phoenixToday } from '@/lib/az-clock'
import { buildGantt, fetchJobGantt, jobGanttKey, projectionText, setMilestoneTargets, type Projection } from '@/lib/gantt'
import { dayText } from '@/lib/hub'
import { createClient } from '@/lib/supabase/client'

const projectedEnd = (p: Projection) => (p.kind === 'projected' ? p.end : null)
const isLate = (p: Projection) => p.kind === 'projected' && p.lateDays > 0

export function JobGantt({ jobId, canEdit }: { jobId: string; canEdit: boolean }) {
  const queryClient = useQueryClient()
  const data = useQuery({ queryKey: jobGanttKey(jobId), queryFn: () => fetchJobGantt(createClient(), jobId), refetchInterval: 30_000 })
  const targets = useMutation({
    mutationFn: (a: { id: string; start: string; end: string }) => setMilestoneTargets(createClient(), a.id, a.start, a.end),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: jobGanttKey(jobId) }),
    onError: (e: Error) => toast.error(`Couldn’t save the dates — ${e.message}`),
  })

  if (!data.data) return data.isError ? <LoadError what="the Gantt" onRetry={() => data.refetch()} /> : <p className="text-muted-foreground">Loading the Gantt…</p>
  const { bars, job } = buildGantt({ today: phoenixToday(), ...data.data })
  const open = (id: string) => {
    const el = document.getElementById(`milestone-${id}`)
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    el?.focus({ preventScroll: true })
  }
  const rows: ChartRow[] = bars.flatMap((b) => [
    {
      id: b.id, label: b.title, status: `${b.percent ?? 0}% · ${projectionText(b.projection)}`, late: isLate(b.projection),
      plannedStart: b.plannedStart, plannedEnd: b.plannedEnd, actual: b.actualDays.map((d) => [d, d] as [string, string]),
      projectedEnd: projectedEnd(b.projection), onOpen: () => open(b.id),
      onTargets: canEdit ? (start: string, end: string) => targets.mutate({ id: b.id, start, end }) : undefined,
    },
    ...b.tasks.map((t): ChartRow => ({
      id: t.id, label: t.title, status: `${t.percent}%`, level: 1,
      plannedStart: t.plannedStart, plannedEnd: t.plannedEnd, actual: t.actualDays.map((d) => [d, d] as [string, string]),
    })),
  ])

  return (
    <section aria-label="Gantt" className="flex min-w-0 flex-col gap-2 rounded-md border p-3">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h3 className="font-semibold">Gantt</h3>
        <span data-testid="gantt-job-status" className={isLate(job.projection) ? 'font-semibold text-destructive' : ''}>
          {job.projection.kind === 'projected' ? `Projected finish ${dayText(job.projection.end)} · ` : ''}{projectionText(job.projection)}
        </span>
        {job.dailyHours !== null && (
          <span className="text-muted-foreground">Crew pace {Math.round(job.dailyHours * 10) / 10} h a day · {Math.round(job.remainingHours * 10) / 10} of {Math.round(job.bidHours * 10) / 10} bid hours left</span>
        )}
      </div>
      {canEdit && bars.length > 0 && <p className="text-sm text-muted-foreground">Drag the ends of a milestone’s planned bar to set its target dates.</p>}
      <GanttChart rows={rows} label="Job Gantt" empty="Add a milestone to see the Gantt." />
    </section>
  )
}
