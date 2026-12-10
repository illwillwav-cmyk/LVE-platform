'use client'

import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Camera, Check, ChevronRight, Hash } from 'lucide-react'
import Link from 'next/link'
import { toast } from 'sonner'
import { GROUPED, Section } from '@/components/tech/today-list'
import { StatusChip } from '@/components/ui/status-chip'
import { jobLabel } from '@/lib/job-common'
import { createClient } from '@/lib/supabase/client'
import { startsTask } from '@/lib/task-instructions'
import { myJobKey, myJobsKey, setMyTaskStatus, type MyJobCard, type MyTaskRow } from '@/lib/tech'
import { dueToday } from '@/lib/today'

// Crew-safe: no money import. Today's "Due today": the tech's tasks due today or overdue. A round 44 px box sends a task
// for review (Finished) with a 5 s Undo; a task that has counts opens its card (the count stepper) instead; a blocked
// task or one that needs a photo first just links to the job. Inside the page's View as fieldset, so disabled there.
// `gate`: ticking a task not yet started first passes its special instruction's popup (useInstructionGate).
export function DueToday({ rows, className, gate }: { rows: MyTaskRow[]; className?: string; gate?: (taskId: string, then: () => void) => void }) {
  const due = dueToday(rows)
  if (due.rows.length === 0) return null
  return (
    <Section title="Due today" className={className}>
      <p className="-mt-1 text-ink-muted"><span className="font-mono">{due.finished} of {due.rows.length}</span> finished</p>
      <ul className={GROUPED}>
        {due.rows.map((r) => <DueRow key={r.id} row={r} gate={gate} />)}
      </ul>
    </Section>
  )
}

export type DueKind = 'tick' | 'count' | 'blocked' | 'photo'
// What a row offers: a tick only when Finished needs nothing more on the card.
export const dueKind = (r: Pick<MyTaskRow, 'status' | 'requires_photo' | 'progress_total'>): DueKind =>
  r.status === 'blocked' ? 'blocked' : r.requires_photo && r.status !== 'review' ? 'photo' : r.progress_total !== null && r.status !== 'review' ? 'count' : 'tick'

// Finished on a task still To do starts it too, so its instruction must be read first.
export const tickStarts = (r: Pick<MyTaskRow, 'status'>) => startsTask(r.status, 'review')

function DueRow({ row, gate }: { row: MyTaskRow; gate?: (taskId: string, then: () => void) => void }) {
  const queryClient = useQueryClient()
  const save = useMutation({
    mutationFn: (status: 'review' | 'in_progress') => setMyTaskStatus(createClient(), row.id, status),
    onSuccess: (_saved, status) => {
      queryClient.setQueryData<MyJobCard[]>(myJobsKey, (d) =>
        d?.map((j) => (j.id === row.jobId ? { ...j, tasks: j.tasks.map((t) => (t.id === row.id ? { ...t, status } : t)) } : j)))
      void queryClient.invalidateQueries({ queryKey: myJobKey(row.jobId) })
      if (status === 'review') toast(`Finished: ${row.title}`, { duration: 5000, action: { label: 'Undo', onClick: () => save.mutate('in_progress') } })
    },
    onError: (e) => toast.error(`Not saved: ${e.message}`),
  })
  // Shown as saved while it goes (offline it waits, paused, and SaveStatus reads Offline).
  const status = save.isPending ? save.variables : row.status
  const checked = status === 'review'
  const kind = dueKind({ ...row, status })
  const href = `/my/jobs/${row.jobId}`
  const round = 'grid size-11 shrink-0 place-items-center rounded-full'
  return (
    <li className="flex min-h-[52px] items-center gap-2 pr-2 pl-2" data-due-row={kind}>
      {kind === 'tick' ? (
        <button type="button" role="checkbox" aria-checked={checked} aria-label={`Finished: ${row.title}`} className={round}
          onClick={() => {
            if (checked) return save.mutate('in_progress')
            const finish = () => save.mutate('review')
            if (gate && tickStarts({ status })) gate(row.id, finish)
            else finish()
          }}>
          <span aria-hidden className={`grid size-[26px] place-items-center rounded-full border-2 ${checked ? 'border-status-done bg-status-done text-white' : 'border-line2'}`}>
            {checked ? <Check className="size-4 stroke-[3]" /> : null}
          </span>
        </button>
      ) : kind === 'count' ? (
        <Link href={`${href}#task-${row.id}`} aria-label={`Update the count: ${row.title}`} className={`${round} text-navy`}>
          <Hash className="size-5" aria-hidden />
        </Link>
      ) : (
        <span aria-hidden className={`${round} text-ink-muted`}>{kind === 'photo' ? <Camera className="size-5" /> : null}</span>
      )}
      <Link href={href} className="flex min-h-11 min-w-0 flex-1 items-center gap-2 py-1.5">
        <span className="flex min-w-0 flex-1 flex-col">
          <span className={`break-words ${checked ? 'text-ink-muted line-through' : 'font-medium'}`}>{row.title}</span>
          <span className="text-ink-muted">
            <span className="font-mono">{jobLabel(row.jobNumber, row.jobPhase)}</span>
            {row.when === 'overdue' ? <span className="text-status-block-ink"> · Overdue</span> : null}
            {kind === 'photo' ? ' · Photo first' : null}
          </span>
        </span>
        {kind === 'blocked' ? <StatusChip tone="block" className="h-7 px-2.5 text-base">Blocked</StatusChip> : <ChevronRight className="size-5 shrink-0 text-ink-muted" aria-hidden />}
      </Link>
    </li>
  )
}
