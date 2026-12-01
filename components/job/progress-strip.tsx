'use client'
// Crew-safe: the office job page and the supervisor's field job page. Imports lib/hub only, no money.
import { useIsMutating, useQuery, useQueryClient } from '@tanstack/react-query'
import Link from 'next/link'
import { useEffect, useId } from 'react'
import { LoadError } from '@/components/load-error'
import { dayText, fetchJobHub, jobHubKey, milestoneViews, nextJobVisit, nextMilestone, nextVisitByTask, percentComplete, unscheduled, visitText } from '@/lib/hub'
import { toLocalDateKey } from '@/lib/schedule'
import { createClient } from '@/lib/supabase/client'

export const useJobHub = (jobId: string) =>
  useQuery({ queryKey: jobHubKey(jobId), queryFn: () => fetchJobHub(createClient(), jobId), refetchInterval: 15_000 })

// "62% complete · 18 of 29 tasks done · 3 to review", the next milestone and visit, and the open tasks with no visit.
export function ProgressStrip({ jobId, unscheduledHref }: { jobId: string; unscheduledHref: string }) {
  const id = useId()
  const hub = useJobHub(jobId)
  // Tasks are edited by components that don't know about the hub: re-read it whenever the page's saves settle.
  // ponytail: any mutation on the page triggers it; key it to task edits if this ever costs too much.
  const queryClient = useQueryClient()
  const saving = useIsMutating()
  useEffect(() => {
    if (!saving) queryClient.invalidateQueries({ queryKey: jobHubKey(jobId) })
  }, [saving, queryClient, jobId])
  if (!hub.data) return hub.isError ? <LoadError what="the job’s progress" onRetry={() => hub.refetch()} /> : null
  const { tasks, milestones, links, visits } = hub.data
  const now = new Date()
  const p = percentComplete(tasks)
  const next = nextMilestone(milestoneViews(milestones, tasks, toLocalDateKey(now)).milestones)
  const visit = nextJobVisit(visits, now)
  const loose = unscheduled(tasks, nextVisitByTask(links, visits, now)).length
  return (
    <section aria-label="Job progress" className="flex flex-col gap-1 rounded-md border px-3 py-2 text-base">
      {p.percent === null ? <p>No tasks yet</p> : (
        <>
          <label htmlFor={id}>
            {p.percent}% complete · {p.done} of {p.total} tasks done{p.review > 0 && ` · ${p.review} to review`}
          </label>
          <progress id={id} value={p.percent} max={100} className="h-2 w-full accent-primary" />
        </>
      )}
      {next && (
        <p className={next.overdue ? 'text-destructive' : ''}>
          Next milestone: {next.title}{next.due_date && `, due ${dayText(next.due_date)}`}
          {next.percent !== null && ` · ${next.percent}%`}{next.overdue && <b> · Overdue</b>}
        </p>
      )}
      <p>Next visit: {visit ? visitText(visit.starts_at) : 'None booked'}</p>
      {loose > 0 && (
        <Link href={unscheduledHref} className="flex min-h-11 items-center self-start underline">
          {loose === 1 ? '1 task with no visit' : `${loose} tasks with no visit`}
        </Link>
      )}
    </section>
  )
}
