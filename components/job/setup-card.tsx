'use client'

import { useQuery } from '@tanstack/react-query'
import { CheckCircle2, Circle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { fetchJobFiles, jobFilesKey } from '@/lib/job-files'
import { LoadError } from '@/components/load-error'
import { setupLines, setupProgress, type SetupKey } from '@/lib/job-setup'
import type { JobData, JobEdit } from '@/lib/jobs'
import { createClient } from '@/lib/supabase/client'
import { fetchTasks, tasksKey } from '@/lib/tasks'

const FIELD_BY_KEY: Partial<Record<SetupKey, 'site_address' | 'site_contact' | 'scope_of_work'>> = {
  site_address: 'site_address',
  site_contact: 'site_contact',
  scope: 'scope_of_work',
}

export function JobSetupCard({
  job,
  edit,
  onFocusField,
  onGoTab,
  plan,
  planRetry,
}: {
  job: JobData['job']
  edit: (e: JobEdit) => void
  onFocusField: (field: 'site_address' | 'site_contact' | 'scope_of_work') => void
  onGoTab: (q: Record<string, string>) => void
  plan: { hasVisit: boolean; hasCheckin: boolean; unordered: number } | null
  planRetry?: () => void   // the material/visit read failed
}) {
  const tasksQuery = useQuery({
    queryKey: tasksKey(job.id),
    queryFn: () => fetchTasks(createClient(), job.id),
    enabled: job.status === 'active' && !job.setup_hidden.includes('all'),
  })
  const filesQuery = useQuery({
    queryKey: jobFilesKey(job.id),
    queryFn: () => fetchJobFiles(createClient(), job.id, ['print', 'office']),
    staleTime: 5 * 60_000,
    enabled: job.status === 'active' && !job.setup_hidden.includes('all'),
  })

  if (job.status !== 'active' || job.setup_hidden.includes('all')) return null
  if (!plan && planRetry) {
    return (
      <section aria-label="Get this job ready" className="rounded-lg border bg-card p-4">
        <LoadError what="the setup list" onRetry={planRetry} />
      </section>
    )
  }
  if (!tasksQuery.data || !filesQuery.data || !plan) return null   // loading: nothing flashes up and away

  const tasks = tasksQuery.data.map((t) => ({
    title: t.title,
    status: t.status,
    assigneeCount: t.assigneeIds.length,
  }))
  const printCount = filesQuery.data.filter((f) => f.kind === 'print').length
  const input = {
    job: {
      site_address: job.site_address,
      site_contact: job.site_contact,
      scope_of_work: job.scope_of_work,
      setup_hidden: job.setup_hidden,
    },
    tasks,
    printCount,
    unordered: plan.unordered,
    hasVisit: plan.hasVisit,
    hasCheckin: plan.hasCheckin,
  }
  const progress = setupProgress(input)
  if (progress.complete) return null

  const lines = setupLines(input)

  function doneSummary(key: SetupKey): string {
    switch (key) {
      case 'site_address': return job.site_address.trim()
      case 'site_contact': return job.site_contact.trim()
      case 'scope': {
        const s = job.scope_of_work.trim()
        return s.length > 80 ? `${s.slice(0, 80)}…` : s
      }
      case 'tasks': {
        const open = tasks.filter((t) => t.status !== 'done').length
        return open === 1 ? '1 task ready' : `${open} tasks ready`
      }
      case 'crew': {
        const assigned = tasks.filter((t) => t.status !== 'done' && t.assigneeCount > 0).length
        return assigned === 1 ? '1 task assigned' : `${assigned} tasks assigned`
      }
      case 'prints': return printCount === 1 ? '1 print uploaded' : `${printCount} prints uploaded`
      case 'material': return plan!.unordered === 0 ? 'Nothing left to order' : 'Work has started'
      case 'visit': return plan!.hasVisit ? 'A visit is on the schedule' : 'The crew has checked in'
    }
  }

  function handleAction(key: SetupKey) {
    const f = FIELD_BY_KEY[key]
    if (f) return onFocusField(f)
    if (key === 'prints') return onGoTab({ tab: 'files' })
    if (key === 'material') return onGoTab({ tab: 'materials' })
    if (key === 'visit') return onGoTab({ tab: 'plan', visit: 'new' })   // opens the visit dialog
    onGoTab({ tab: 'tasks' })
  }

  function hideKey(key: SetupKey) {
    if (job.setup_hidden.includes(key)) return
    edit({ type: 'job.update', patch: { setup_hidden: [...job.setup_hidden, key] } })
  }

  return (
    <section aria-label="Get this job ready" className="rounded-lg border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3">
        <div>
          <h2 className="text-base font-semibold">Get this job ready</h2>
          <p className="text-xs text-muted-foreground">Ready {progress.ready} of {progress.total}</p>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => edit({ type: 'job.update', patch: { setup_hidden: ['all'] } })}
        >
          Hide this list
        </Button>
      </div>
      <ul className="divide-y">
        {lines.map((line) => {
          const ready = line.done || line.hidden
          return (
            <li key={line.key} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
              <div className="flex min-w-0 flex-1 basis-40 items-start gap-2.5">
                {ready ? (
                  <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-600" aria-hidden />
                ) : (
                  <Circle className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
                )}
                <div className="min-w-0 flex-1">
                  <div className={ready ? 'font-medium text-muted-foreground' : 'font-medium'}>{line.label}</div>
                  <p className="truncate text-xs text-muted-foreground">
                    {line.done ? doneSummary(line.key) : line.hidden ? 'Not needed for this job' : line.hint}
                  </p>
                </div>
              </div>
              {!ready && (
                <div className="flex flex-wrap items-center gap-2">
                  <Button type="button" variant="outline" size="sm" className="max-md:min-h-11" onClick={() => handleAction(line.key)}>
                    {line.action}
                  </Button>
                  <button
                    type="button"
                    className="text-xs text-muted-foreground underline-offset-4 hover:underline max-md:min-h-11"
                    onClick={() => hideKey(line.key)}
                  >
                    Not needed for this job
                  </button>
                </div>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
