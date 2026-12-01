'use client'

import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Package } from 'lucide-react'
import Link from 'next/link'
import { useState } from 'react'
import { ReadButton } from '@/components/guide/read-button'
import { photoCount, PhotoInput } from '@/components/tech/photo-input'
import { RoadblockForm } from '@/components/tech/roadblock-form'
import { TaskProgress } from '@/components/tech/ui/task-progress'
import { Button } from '@/components/ui/button'
import type { TaskGuide } from '@/lib/guides'
import type { JobFile } from '@/lib/job-files'
import type { Roadblock } from '@/lib/roadblocks'
import { createClient } from '@/lib/supabase/client'
import { formatMaterialLine, type TaskLineItem } from '@/lib/task-scope'
import { isOverdue, TASK_PRIORITIES, TASK_STATUSES, type TaskRow } from '@/lib/tasks'
import { addTaskPhotos, canSendForReview, myJobKey, myJobsKey, setMyTaskStatus, type MyJob } from '@/lib/tech'
import { Badge } from '@/components/ui/badge'

type MyStatus = 'in_progress' | 'review'

// `roadblocks` are the open ones on this task; `photos` the photos on it; `guides` the guides on it; `lineItems` the linked devices/materials.
export function MyTaskCard({ task, today, userId, roadblocks, photos, guides, lineItems = [] }: {
  task: TaskRow; today: string; userId: string; roadblocks: Pick<Roadblock, 'id' | 'reason'>[]; photos: JobFile[]; guides: TaskGuide[]; lineItems?: TaskLineItem[]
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
  const big = 'h-11 flex-1 px-3 text-base'
  const reachedTotal = task.progress_total !== null && Number(task.progress_done) >= Number(task.progress_total)

  return (
    <li className="flex flex-col gap-2.5 rounded-xl border border-border bg-card p-4 text-base shadow-2xs">
      <div className="flex items-start gap-2">
        <p className="min-w-0 flex-1 font-semibold break-words">{task.title}</p>
        {task.punch && <Badge variant="outline" className="h-6 text-base">Punch</Badge>}
      </div>
      {task.description && <p className="break-words whitespace-pre-wrap text-muted-foreground">{task.description}</p>}
      {lineItems.length > 0 && (
        <div className="rounded-lg bg-muted/50 p-3 text-base">
          <p className="mb-1 flex items-center gap-1.5 font-semibold text-muted-foreground">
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
      <p className="flex flex-wrap gap-x-3 gap-y-1 text-muted-foreground">
        <span>{label(TASK_STATUSES, status)}</span>
        <span>{label(TASK_PRIORITIES, task.priority)} priority</span>
        {task.due_date && <span className={isOverdue(task, today) ? 'font-medium text-destructive' : ''}>Due {task.due_date}</span>}
        {task.requires_photo && <span className="rounded-full bg-amber-100 px-2 text-amber-900">Photo required</span>}
      </p>

      <TaskProgress
        taskId={task.id}
        done={Number(task.progress_done ?? 0)}
        total={task.progress_total !== null ? Number(task.progress_total) : null}
        unit={task.progress_unit ?? ''}
        status={status}
        readOnly={blocked || status === 'done'}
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
          {roadblocks.map((r) => <li key={r.id} className="break-words whitespace-pre-wrap">{r.reason}</li>)}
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
        <div className="flex flex-wrap gap-2">
          <Button variant={status === 'in_progress' ? 'default' : 'outline'} aria-pressed={status === 'in_progress'} className={big}
            disabled={save.isPending || blocked} aria-describedby={blocked ? `${task.id}-blocked` : undefined}
            onClick={() => save.mutate('in_progress')}>Start</Button>
          <Button variant={status === 'blocked' ? 'default' : 'outline'} aria-pressed={status === 'blocked'} className={big}
            disabled={save.isPending} onClick={() => setAsking(true)}>Blocked</Button>
          <Button
            variant={status === 'review' || (reachedTotal && ready && !blocked) ? 'default' : 'outline'}
            aria-pressed={status === 'review'}
            className={big}
            disabled={save.isPending || !ready || blocked}
            aria-describedby={blocked ? `${task.id}-blocked` : ready ? undefined : `${task.id}-photo-first`}
            onClick={() => save.mutate('review')}
          >
            Finished
          </Button>
        </div>
      )}
      {blocked && <p id={`${task.id}-blocked`} className="text-muted-foreground">The office or a supervisor moves it on once the problem is resolved</p>}
      {task.status !== 'done' && !blocked && !ready && <p id={`${task.id}-photo-first`} className="text-muted-foreground">Add a photo first</p>}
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
