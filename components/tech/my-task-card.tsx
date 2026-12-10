'use client'

import { useMutation, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, Check, Package } from 'lucide-react'
import Link from 'next/link'
import { useState } from 'react'
import { ReadButton } from '@/components/guide/read-button'
import { photoCount, PhotoInput } from '@/components/tech/photo-input'
import { RoadblockForm } from '@/components/tech/roadblock-form'
import { SpecialInstructionBox } from '@/components/tech/special-instruction'
import { TaskProgress } from '@/components/tech/ui/task-progress'
import { Button } from '@/components/ui/button'
import type { TaskGuide } from '@/lib/guides'
import type { JobFile } from '@/lib/job-files'
import type { Roadblock } from '@/lib/roadblocks'
import { createClient } from '@/lib/supabase/client'
import { startsTask } from '@/lib/task-instructions'
import { formatMaterialLine, type TaskLineItem } from '@/lib/task-scope'
import { isOverdue, TASK_STATUSES, type TaskRow } from '@/lib/tasks'
import { addTaskPhotos, canSendForReview, myJobKey, myJobsKey, setMyTaskStatus, type MyJob } from '@/lib/tech'
import { MonoId, STATUS_EDGE, StatusChip } from '@/components/ui/status-chip'
import { pinTone } from '@/lib/plans'

type MyStatus = 'in_progress' | 'review'

// The tech-size chip and mono ID (16 px text in main).
const CHIP = 'h-7 px-2.5 text-base'
// A blocked line names its problem by pin code and opens it on the plan when it has a pin.
export type ProblemRef = { code: string; pinId: string }

// `roadblocks` are the open ones on this task; `photos` the photos on it; `guides` the guides on it; `lineItems` the linked devices/materials.
// `code` is the task's pin code (T-1) when it is pinned; `problemCodes` the pinned problems by roadblock id.
// `onStart` runs Start through the special-instruction popup (`start` goes after OK, or at once when none is due).
export function MyTaskCard({ task, today, userId, roadblocks, photos, guides, lineItems = [], code, problemCodes, onStart }: {
  task: TaskRow; today: string; userId: string; roadblocks: Pick<Roadblock, 'id' | 'reason' | 'kind'>[]; photos: JobFile[]; guides: TaskGuide[]; lineItems?: TaskLineItem[]
  code?: string; problemCodes?: Map<string, ProblemRef>; onStart?: (start: () => void) => void
}) {
  const queryClient = useQueryClient()
  const [asking, setAsking] = useState(false)   // Blocked asks why instead of saving a status
  const [failed, setFailed] = useState<File[]>([])
  const save = useMutation({
    mutationFn: (status: MyStatus) => setMyTaskStatus(createClient(), task.id, status),
    onSuccess: (_saved, status) => {
      queryClient.setQueryData<MyJob | null>(myJobKey(task.job_id), (d) =>
        d ? { ...d, tasks: d.tasks.map((t) => (t.id === task.id ? { ...t, status } : t)) } : d)
      queryClient.invalidateQueries({ queryKey: myJobsKey })
    },
    onError: () => void queryClient.invalidateQueries({ queryKey: myJobKey(task.job_id) }),
  })
  const upload = useMutation({
    mutationFn: (files: File[]) => addTaskPhotos(createClient(), userId, task.job_id, task.id, files),
    onSuccess: (left) => setFailed(left),
    onSettled: () => void queryClient.invalidateQueries({ queryKey: myJobKey(task.job_id) }),
  })
  const status = save.isPending ? save.variables : task.status
  const label = (list: { id: string; label: string }[], id: string) => list.find((x) => x.id === id)?.label ?? id
  const ready = canSendForReview(task, photos.length)
  const blocked = task.status === 'blocked'
  const small = 'h-12 flex-1 rounded-xl px-3 text-base font-semibold'
  const [firstLine, ...moreLines] = (task.description ?? '').split('\n')
  const rest = moreLines.join('\n').trim()

  return (
    <li className={`flex scroll-mt-32 flex-col gap-2.5 rounded-[14px] border border-line border-l-4 bg-surface py-3.5 pr-4 pl-[18px] text-base shadow-card ${STATUS_EDGE[pinTone({ kind: 'task', status })]}`} id={`task-${task.id}`}>
      <div className="flex flex-wrap items-center gap-1.5">
        <StatusChip tone={pinTone({ kind: 'task', status })} className={CHIP}>{label(TASK_STATUSES, status)}</StatusChip>
        {task.punch && <StatusChip tone="todo" className={CHIP}>Punch</StatusChip>}
        {task.requires_photo && <StatusChip tone="prog" className={CHIP}>Photo required</StatusChip>}
        {task.due_date && <StatusChip tone={isOverdue(task, today) ? 'block' : 'todo'} className={CHIP}>Due {dueWord(task.due_date)}</StatusChip>}
      </div>
      <p className="text-lg leading-tight font-semibold tracking-[-.015em] break-words">{task.title}</p>
      {(code || firstLine) && (
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-ink-muted">
          {code && <MonoId className={CHIP}>{code}</MonoId>}
          {firstLine && <span className="min-w-0 break-words">{firstLine}</span>}
        </p>
      )}
      {rest && <p className="break-words whitespace-pre-wrap text-ink-muted">{rest}</p>}
      <SpecialInstructionBox text={task.special_instruction ?? ''} />
      {lineItems.length > 0 && (
        <div className="rounded-lg bg-muted/50 p-3 text-base">
          <p className="mb-1 flex items-center gap-1.5 font-semibold text-ink-muted">
            <Package className="size-4" aria-hidden />
            Materials &amp; devices for this task
          </p>
          <ul className="flex flex-col gap-0.5 text-base">
            {lineItems.map((li) => (
              <li key={li.job_material_id} className="break-words">
                • {formatMaterialLine(li.material)}
              </li>
            ))}
          </ul>
        </div>
      )}
      <TaskProgress
        taskId={task.id}
        done={Number(task.progress_done ?? 0)}
        total={task.progress_total !== null ? Number(task.progress_total) : null}
        unit={task.progress_unit ?? ''}
        status={status}
        readOnly={blocked || status === 'done'}
        beforeStart={onStart}
        onChange={(next) => {
          queryClient.setQueryData<MyJob | null>(myJobKey(task.job_id), (d) =>
            d
              ? {
                  ...d,
                  tasks: d.tasks.map((t) =>
                    t.id === task.id
                      ? {
                          ...t,
                          progress_done: next.done,
                          progress_total: next.total,
                          progress_unit: next.unit,
                          status: t.status === 'todo' ? 'in_progress' : t.status,
                        }
                      : t,
                  ),
                }
              : d,
          )
        }}
      />

      {status === 'blocked' && roadblocks.length > 0 && (
        <ul className="flex flex-col" aria-label="What is blocking it">
          {roadblocks.map((r) => {
            const ref = problemCodes?.get(r.id)
            const line = r.kind === 'problem' ? `Problem${ref ? ` ${ref.code}` : ''} · ${r.reason}` : r.reason
            return (
              <li key={r.id}>
                {r.kind === 'problem' ? (
                  <Link href={ref ? `?view=plans&pin=${ref.pinId}` : '?sheet=problem'} scroll={false}
                    className="flex min-h-11 items-start gap-1.5 py-2 font-semibold break-words whitespace-pre-wrap text-status-block-ink">
                    <AlertTriangle className="mt-1 size-4 shrink-0" aria-hidden />{line}
                  </Link>
                ) : (
                  <p className="flex items-start gap-1.5 py-1 break-words whitespace-pre-wrap text-status-block-ink">
                    <AlertTriangle className="mt-1 size-4 shrink-0" aria-hidden />{line}
                  </p>
                )}
              </li>
            )
          })}
        </ul>
      )}
      {guides.length > 0 && (
        <div role="group" aria-labelledby={`${task.id}-guides`} className="flex flex-col gap-1">
          <p id={`${task.id}-guides`} className="font-medium">How to do this</p>
          <ul className="flex flex-col gap-1">
            {guides.map((g) => (
              <li key={g.guideId} className="flex flex-wrap items-center gap-x-3">
                <Link href={`/guides/${g.guideId}?task=${task.id}`} className="flex min-h-11 items-center break-words underline">{g.title}</Link>
                {g.mustRead && <span className="rounded-full bg-amber-100 px-2 text-amber-900">Must read</span>}
                <ReadButton guide={g} onRead={() => void queryClient.invalidateQueries({ queryKey: myJobKey(task.job_id) })} />
              </li>
            ))}
          </ul>
        </div>
      )}
      {task.requires_photo && task.status !== 'done' && (
        <div role="group" aria-label="Add photo" className="flex flex-col gap-2">
          <p>{photoCount(photos.length)} on this task{upload.isPending && ' · Uploading…'}</p>
          <PhotoInput files={[]} onChange={(files) => upload.mutate(files)} />
          {failed.length > 0 && (
            <p role="alert" className="flex flex-wrap items-center gap-2 text-destructive">
              <span>{photoCount(failed.length)} didn’t upload.</span>
              <Button variant="outline" className="h-11 px-4 text-base" disabled={upload.isPending} onClick={() => upload.mutate(failed)}>Retry</Button>
            </p>
          )}
        </div>
      )}
      {task.status !== 'done' && (
        <div className="flex flex-col gap-2">
          {/* Blocked: no Finished (the mockup's red problem line takes its place); Start stays, off. */}
          {!blocked && (
            <Button variant="outline" aria-pressed={status === 'review'}
              className="h-[52px] w-full gap-2 rounded-xl border-[1.5px] border-status-done bg-surface text-base font-bold text-status-done-ink hover:bg-status-done-50 aria-pressed:bg-status-done-50"
              disabled={save.isPending || !ready}
              aria-describedby={ready ? undefined : `${task.id}-photo-first`}
              onClick={() => (onStart && startsTask(status, 'review') ? onStart(() => save.mutate('review')) : save.mutate('review'))}
            >
              <Check className="size-5" aria-hidden />
              Finished
            </Button>
          )}
          <div className="flex gap-2">
            <Button variant="secondary" aria-pressed={status === 'in_progress'} className={`${small} aria-pressed:bg-status-prog-50 aria-pressed:text-status-prog-ink`}
              disabled={save.isPending || blocked} aria-describedby={blocked ? `${task.id}-blocked` : undefined}
              onClick={() => (onStart ? onStart(() => save.mutate('in_progress')) : save.mutate('in_progress'))}>{status === 'in_progress' && <Check className="size-4" aria-hidden />}Start</Button>
            <Button variant="secondary" aria-pressed={status === 'blocked'} className={`${small} aria-pressed:bg-status-block-50 aria-pressed:text-status-block-ink`}
              disabled={save.isPending} onClick={() => setAsking(true)}>Blocked</Button>
          </div>
        </div>
      )}
      {blocked && <p id={`${task.id}-blocked`} className="text-ink-muted">The office or a supervisor moves it on once the problem is resolved</p>}
      {task.status !== 'done' && !blocked && !ready && <p id={`${task.id}-photo-first`} className="text-ink-muted">Add a photo first</p>}
      <RoadblockForm jobId={task.job_id} userId={userId} taskId={task.id} open={asking} onClose={() => setAsking(false)} />
      {save.isError && (
        <p role="alert" className="flex flex-wrap items-center gap-2 text-destructive">
          <span className="min-w-0 break-words">Not saved: {save.error.message}</span>
          {task.status !== 'done' && (
            <Button variant="outline" className="h-11 px-4 text-base" onClick={() => save.mutate(save.variables)}>Retry</Button>
          )}
        </p>
      )}
    </li>
  )
}

// "Dec 9" from a YYYY-MM-DD day (no time zone shift: it is a calendar day).
function dueWord(day: string): string {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' })
}
