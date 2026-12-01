'use client'

import { TaskProgress } from '@/components/tech/ui/task-progress'
import { Button } from '@/components/ui/button'
import type { TaskAnswer } from '@/lib/checkout'
import { TASK_STATUSES, type TaskRow } from '@/lib/tasks'

function statusLabel(status: string) {
  return TASK_STATUSES.find((s) => s.id === status)?.label ?? status
}

function TaskAnswerRow({
  task,
  answer,
  onChange,
}: {
  task: TaskRow
  answer: TaskAnswer | undefined
  onChange: (next: TaskAnswer) => void
}) {
  const current = answer?.answer
  const done = answer?.done ?? Number(task.progress_done ?? 0)
  const total = answer?.total ?? (task.progress_total !== null ? Number(task.progress_total) : undefined)
  const unit = answer?.unit ?? (task.progress_unit || '')
  const reachedTotal = total !== undefined && done >= total

  return (
    <li className="flex flex-col gap-2.5 rounded-xl border bg-card p-3.5 text-base">
      <p className="font-semibold break-words">{task.title}</p>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <Button
          type="button"
          variant={current === 'finished' ? 'default' : 'outline'}
          aria-pressed={current === 'finished'}
          className={`h-11 text-base ${
            current !== 'finished' && reachedTotal ? 'border-primary bg-primary/10 text-primary' : ''
          }`}
          onClick={() => onChange({ taskId: task.id, answer: 'finished', done, total, unit })}
        >
          Finished
        </Button>
        <Button
          type="button"
          variant={current === 'started' ? 'default' : 'outline'}
          aria-pressed={current === 'started'}
          className="h-11 text-base"
          onClick={() => onChange({ taskId: task.id, answer: 'started', done, total, unit })}
        >
          Started, not finished
        </Button>
        <Button
          type="button"
          variant={current === 'not_today' ? 'default' : 'outline'}
          aria-pressed={current === 'not_today'}
          className="h-11 text-base"
          onClick={() => onChange({ taskId: task.id, answer: 'not_today' })}
        >
          Didn’t get to it
        </Button>
      </div>

      {current === 'started' ? (
        <div className="rounded-lg bg-muted/40 p-2.5">
          <TaskProgress
            taskId={task.id}
            done={done}
            total={total ?? null}
            unit={unit}
            status={task.status}
            localOnly
            onChange={(next) =>
              onChange({
                taskId: task.id,
                answer: 'started',
                done: next.done,
                total: next.total ?? undefined,
                unit: next.unit,
              })
            }
          />
        </div>
      ) : null}
    </li>
  )
}

export function SlideTasks({
  tasks,
  answers,
  onSetAnswer,
}: {
  tasks: TaskRow[]
  answers: TaskAnswer[]
  onSetAnswer: (next: TaskAnswer) => void
}) {
  const byId = new Map(answers.map((a) => [a.taskId, a]))
  const inProgress = tasks.filter((t) => t.status === 'in_progress')
  const readOnly = tasks.filter((t) => t.status === 'blocked' || t.status === 'review')
  const other = tasks.filter((t) => t.status === 'todo' || t.status === 'scheduled')

  if (inProgress.length + readOnly.length + other.length === 0) {
    return <p className="text-base text-muted-foreground">No tasks on your list for this job.</p>
  }

  return (
    <div className="flex flex-col gap-4 text-base">
      <p className="text-muted-foreground">What did you work on today?</p>

      {inProgress.length > 0 ? (
        <ul className="flex flex-col gap-3">
          {inProgress.map((t) => (
            <TaskAnswerRow key={t.id} task={t} answer={byId.get(t.id)} onChange={onSetAnswer} />
          ))}
        </ul>
      ) : null}

      {readOnly.length > 0 ? (
        <section className="flex flex-col gap-2">
          <h3 className="text-base font-semibold text-muted-foreground">Already blocked or in review</h3>
          <ul className="flex flex-col gap-2">
            {readOnly.map((t) => (
              <li key={t.id} className="flex items-center justify-between gap-2 rounded-xl border bg-muted/30 p-3">
                <span className="min-w-0 break-words font-medium">{t.title}</span>
                <span className="shrink-0 rounded-full bg-muted px-2.5 py-0.5 text-muted-foreground">
                  {statusLabel(t.status)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {other.length > 0 ? (
        <details open={other.some((t) => byId.has(t.id))} className="rounded-xl border bg-card">
          <summary className="flex h-12 cursor-pointer list-none items-center justify-between px-3.5 font-semibold">
            <span>Other tasks on this job ({other.length})</span>
            <span aria-hidden className="text-muted-foreground">›</span>
          </summary>
          <ul className="flex flex-col gap-3 px-3 pb-3">
            {other.map((t) => (
              <TaskAnswerRow key={t.id} task={t} answer={byId.get(t.id)} onChange={onSetAnswer} />
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  )
}
