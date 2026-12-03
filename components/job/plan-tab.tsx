'use client'
// Crew-safe: the office job page's Plan tab and the supervisor's field job page. No money anywhere.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { usePathname, useRouter } from 'next/navigation'
import { useState } from 'react'
import { toast } from 'sonner'
import { JobGantt } from '@/components/job/job-gantt'
import { useJobHub } from '@/components/job/progress-strip'
import { LoadError } from '@/components/load-error'
import { VisitDialog, type CrewMember } from '@/components/schedule/visit-dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { jobGanttKey } from '@/lib/gantt'
import {
  dayText, deleteMilestone, jobHubKey, milestoneViews, nextVisitByTask, saveMilestone, setTaskMilestone, unscheduled, visitText,
  type HubTask, type MilestoneInput, type MilestoneView,
} from '@/lib/hub'
import { profilesQuery } from '@/lib/job-common'
import { fetchActiveJobsForSchedule, scheduleActiveJobsKey, toLocalDateKey } from '@/lib/schedule'
import { createClient } from '@/lib/supabase/client'
import { TASK_STATUSES, tasksKey } from '@/lib/tasks'

const selectClass = 'h-11 rounded-md border bg-background px-2 text-base'

// newVisit: opened from the flow bar's Schedule first visit (?visit=new), so the visit dialog opens at once.
export function PlanTab({ jobId, readOnly, jobHrefPrefix, newVisit = false }: {
  jobId: string; readOnly: boolean; jobHrefPrefix: '/jobs' | '/field/jobs'; newVisit?: boolean
}) {
  const queryClient = useQueryClient()
  const router = useRouter()
  const pathname = usePathname()
  const hub = useJobHub(jobId)
  const [title, setTitle] = useState('')
  const [due, setDue] = useState('')
  const [visitFor, setVisitFor] = useState<string[] | null>(newVisit && !readOnly ? [] : null)
  const closeVisit = () => {
    setVisitFor(null)
    if (newVisit) router.replace(`${pathname}?tab=plan`, { scroll: false })   // a reload doesn't open it again
  }
  const jobs = useQuery({ queryKey: scheduleActiveJobsKey, queryFn: () => fetchActiveJobsForSchedule(createClient()), enabled: visitFor !== null })
  const { data: profiles } = useQuery({ ...profilesQuery, enabled: visitFor !== null })
  const crew: CrewMember[] = (profiles ?? []).filter((p) => p.role === 'tech' || p.role === 'supervisor' || p.role === 'office')

  const done = () => {
    queryClient.invalidateQueries({ queryKey: jobHubKey(jobId) })
    queryClient.invalidateQueries({ queryKey: jobGanttKey(jobId) })
    queryClient.invalidateQueries({ queryKey: tasksKey(jobId) })
  }
  const onError = (e: Error) => toast.error(`Couldn’t save — ${e.message}`)
  const save = useMutation({ mutationFn: (m: MilestoneInput) => saveMilestone(createClient(), m), onSuccess: done, onError })
  const remove = useMutation({ mutationFn: (id: string) => deleteMilestone(createClient(), id), onSuccess: done, onError })
  const move = useMutation({ mutationFn: (a: { taskId: string; milestoneId: string | null }) => setTaskMilestone(createClient(), a.taskId, a.milestoneId), onSuccess: done, onError })
  // Reordering renumbers the milestones 0, 1, 2… and saves the ones whose number changed.
  const reorder = useMutation({
    mutationFn: async (ordered: MilestoneView[]) => {
      for (const [i, m] of ordered.entries()) if (m.sort_order !== i) await saveMilestone(createClient(), { id: m.id, job_id: jobId, title: m.title, sort_order: i })
    },
    onSuccess: done, onError,
  })

  if (!hub.data) return hub.isError ? <LoadError what="the plan" onRetry={() => hub.refetch()} /> : <p className="text-muted-foreground">Loading…</p>
  const now = new Date()
  const today = toLocalDateKey(now)
  const { milestones, none } = milestoneViews(hub.data.milestones, hub.data.tasks, today)
  const next = nextVisitByTask(hub.data.links, hub.data.visits, now)
  const loose = unscheduled(hub.data.tasks, next)
  const shift = (i: number, by: -1 | 1) => {
    const ordered = [...milestones]
    ;[ordered[i], ordered[i + by]] = [ordered[i + by], ordered[i]]
    reorder.mutate(ordered)
  }

  const taskRow = (t: HubTask) => (
    // Below 640 px: the name on its own full-width line, then status · visit muted, then the milestone select full width.
    <li key={t.id} className="flex flex-col gap-1 border-b py-2 last:border-0 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-3 sm:py-1">
      <span className="min-w-0 break-words sm:flex-1 sm:basis-48" data-testid="plan-task-name">{t.title}</span>
      <span className="flex flex-wrap gap-x-1.5 text-muted-foreground sm:contents">{/* 16 px: the supervisor reads this too */}
        <span>{TASK_STATUSES.find((s) => s.id === t.status)?.label}</span>
        {t.progress_total !== null && <><span aria-hidden className="sm:hidden">·</span><span>{t.progress_done} of {t.progress_total}{t.progress_unit && ` ${t.progress_unit}`}</span></>}
        <span aria-hidden className="sm:hidden">·</span>
        <span>{next.has(t.id) ? `Visit ${visitText(next.get(t.id)!)}` : 'No visit'}</span>
      </span>
      {!readOnly && (
        <select aria-label={`Milestone for ${t.title}`} className={`${selectClass} max-sm:w-full`} value={t.milestone_id ?? ''}
          onChange={(e) => move.mutate({ taskId: t.id, milestoneId: e.target.value || null })}>
          <option value="">No milestone</option>
          {milestones.map((m) => <option key={m.id} value={m.id}>{m.title}</option>)}
        </select>
      )}
    </li>
  )
  const taskList = (tasks: HubTask[]) => tasks.length === 0
    ? <p className="text-muted-foreground">No tasks.</p>
    : <ul className="flex flex-col">{tasks.map(taskRow)}</ul>

  return (
    <div className="flex min-w-0 flex-col gap-4 text-base">
      {/* target dates are the office's (the database refuses anyone else) */}
      <JobGantt jobId={jobId} canEdit={!readOnly && jobHrefPrefix === '/jobs'} />
      {!readOnly && (
        <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => {
          e.preventDefault()
          if (!title.trim()) return toast.error('Name the milestone')
          save.mutate({ job_id: jobId, title, due_date: due || null, sort_order: milestones.length }, { onSuccess: () => { setTitle(''); setDue('') } })
        }}>
          <label className="flex flex-col gap-1">Milestone name
            <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Rough-in" className="h-11 md:text-base" />
          </label>
          <label className="flex flex-col gap-1">Due date
            <Input type="date" value={due} onChange={(e) => setDue(e.target.value)} className="h-11 md:text-base" />
          </label>
          <Button type="submit" className="h-11" disabled={save.isPending}>Add milestone</Button>
        </form>
      )}

      {milestones.length === 0 && <p className="text-muted-foreground">No milestones yet.</p>}
      {milestones.map((m, i) => (
        <section key={m.id} id={`milestone-${m.id}`} tabIndex={-1} aria-label={`Milestone ${m.title}`} className="flex scroll-mt-4 flex-col gap-2 rounded-md border p-3">
          <div className="flex flex-wrap items-center gap-2">
            {readOnly ? <h3 className="font-semibold break-words">{m.title}</h3> : (
              <Input aria-label="Milestone name" defaultValue={m.title} key={m.title} className="h-11 w-48 font-semibold md:text-base"
                onBlur={(e) => e.target.value.trim() && e.target.value.trim() !== m.title && save.mutate({ id: m.id, job_id: jobId, title: e.target.value })} />
            )}
            {readOnly ? m.due_date && <span>Due {dayText(m.due_date)}</span> : (
              <Input aria-label={`Due date for ${m.title}`} type="date" defaultValue={m.due_date ?? ''} key={m.due_date ?? ''} className="h-11 w-44 md:text-base"
                onBlur={(e) => (e.target.value || null) !== m.due_date && save.mutate({ id: m.id, job_id: jobId, title: m.title, due_date: e.target.value || null })} />
            )}
            <span className="tabular-nums">{m.percent === null ? 'No tasks yet' : `${m.percent}%`}</span>
            {m.overdue && <b className="text-destructive">Overdue</b>}
            {m.reached_on && <span>Reached {dayText(m.reached_on)}</span>}
            {!readOnly && (
              <span className="ml-auto flex flex-wrap gap-1">
                {m.reached_on
                  ? <Button type="button" variant="outline" className="h-11" onClick={() => save.mutate({ id: m.id, job_id: jobId, title: m.title, reached_on: null })}>Undo reached</Button>
                  : <Button type="button" className="h-11" onClick={() => save.mutate({ id: m.id, job_id: jobId, title: m.title, reached_on: today })}>Mark reached</Button>}
                <Button type="button" variant="outline" className="h-11" aria-label={`Move ${m.title} up`} disabled={i === 0 || reorder.isPending} onClick={() => shift(i, -1)}>↑</Button>
                <Button type="button" variant="outline" className="h-11" aria-label={`Move ${m.title} down`} disabled={i === milestones.length - 1 || reorder.isPending} onClick={() => shift(i, 1)}>↓</Button>
                <Button type="button" variant="outline" className="h-11"
                  onClick={() => confirm(`Delete milestone ${m.title}? Its tasks move to No milestone.`) && remove.mutate(m.id)}>Delete milestone</Button>
              </span>
            )}
          </div>
          {taskList(m.tasks)}
        </section>
      ))}

      <section aria-label="No milestone" className="flex flex-col gap-2 rounded-md border p-3">
        <h3 className="font-semibold">No milestone</h3>
        {taskList(none)}
      </section>

      <section id="unscheduled" aria-label="Tasks with no visit" className="flex scroll-mt-4 flex-col gap-2 rounded-md border p-3">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="font-semibold">Tasks with no visit</h3>
          {!readOnly && loose.length > 0 && (
            <Button type="button" className="ml-auto h-11" onClick={() => setVisitFor(loose.map((t) => t.id))}>Schedule visit</Button>
          )}
        </div>
        {loose.length === 0 ? <p className="text-muted-foreground">Every open task has a visit.</p>
          : <ul className="flex flex-col">{loose.map((t) => <li key={t.id} className="break-words">{t.title}</li>)}</ul>}
      </section>

      {visitFor && jobs.data && (
        <VisitDialog open onClose={closeVisit} visit={null} defaultDate={today} defaultJobId={jobId}
          jobs={jobs.data} crew={crew} jobHrefPrefix={jobHrefPrefix} initialTaskIds={visitFor} />
      )}
    </div>
  )
}
