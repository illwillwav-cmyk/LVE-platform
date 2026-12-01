'use client'

import { PhotoInput, photoCount } from '@/components/tech/photo-input'
import type { TaskAnswer } from '@/lib/checkout'
import type { JobFile } from '@/lib/job-files'
import type { TaskRow } from '@/lib/tasks'

export function SlidePhotos({
  tasks,
  answers,
  existingTaskPhotos,
  taskFiles,
  otherFiles,
  reloadedWithoutPhotos,
  missingIds,
  onSetTaskFiles,
  onSetOtherFiles,
}: {
  tasks: TaskRow[]
  answers: TaskAnswer[]
  existingTaskPhotos: JobFile[]
  taskFiles: Record<string, File[]>
  otherFiles: File[]
  reloadedWithoutPhotos: boolean
  missingIds: string[]
  onSetTaskFiles: (taskId: string, files: File[]) => void
  onSetOtherFiles: (files: File[]) => void
}) {
  const finishedIds = new Set(answers.filter((a) => a.answer === 'finished').map((a) => a.taskId))
  const photoTasks = tasks.filter((t) => finishedIds.has(t.id) && t.requires_photo)

  return (
    <div className="flex flex-col gap-5 text-base">
      {reloadedWithoutPhotos ? (
        <p role="status" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-amber-900">
          Add your photos again before sending.
        </p>
      ) : null}

      {photoTasks.length > 0 ? (
        <section className="flex flex-col gap-3">
          <h3 className="text-base font-semibold">Required task photos</h3>
          {photoTasks.map((t) => {
            const already = existingTaskPhotos.filter((p) => p.task_id === t.id).length
            const picked = taskFiles[t.id] ?? []
            const isMissing = missingIds.includes(t.id)
            return (
              <div
                key={t.id}
                data-photo-slot={t.id}
                className="flex flex-col gap-2 rounded-xl border bg-card p-3.5"
              >
                <p className="font-semibold break-words">{t.title}</p>
                {already > 0 ? (
                  <p className="text-muted-foreground">{photoCount(already)} already on this task</p>
                ) : null}
                <PhotoInput files={picked} onChange={(files) => onSetTaskFiles(t.id, files)} />
                {isMissing ? (
                  <p role="alert" className="font-medium text-destructive">
                    Add a photo for &apos;{t.title}&apos;
                  </p>
                ) : null}
              </div>
            )
          })}
        </section>
      ) : null}

      <section className="flex flex-col gap-2">
        <h3 className="text-base font-semibold">Other photos of today&apos;s work</h3>
        <p className="text-muted-foreground">Optional. Attached to today&apos;s daily report.</p>
        <PhotoInput files={otherFiles} onChange={onSetOtherFiles} />
      </section>
    </div>
  )
}
