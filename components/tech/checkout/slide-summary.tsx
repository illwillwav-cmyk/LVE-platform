'use client'

import { CheckCircle2, Circle, Loader2, XCircle } from 'lucide-react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { SEND_STEPS, type SendStep, type TaskAnswer } from '@/lib/checkout'

const STEP_LABELS: Record<SendStep, string> = {
  photos: 'Photos',
  progress: 'Progress',
  status: 'Tasks',
  report: 'Report',
  checkout: 'Checked out',
}

export type StepStatus = 'idle' | 'running' | 'done' | 'error'

export function SlideSummary({
  answers,
  photoCountTotal,
  hours,
  workDone,
  teamNote,
  sending,
  finished,
  offlineError,
  stepStates,
  failedError,
  onSend,
}: {
  answers: TaskAnswer[]
  photoCountTotal: number
  hours: number
  workDone: string
  teamNote: string
  sending: boolean
  finished: boolean
  offlineError: string | null
  stepStates: Record<SendStep, StepStatus>
  failedError: string | null
  onSend: () => void
}) {
  const finishedCount = answers.filter((a) => a.answer === 'finished').length
  const startedCount = answers.filter((a) => a.answer === 'started').length
  const hasStartedSending = SEND_STEPS.some((s) => stepStates[s] !== 'idle')

  if (finished) {
    return (
      <div className="flex flex-col items-center gap-4 py-4 text-center text-base">
        <CheckCircle2 className="size-12 text-primary" aria-hidden />
        <p className="text-lg font-semibold">Checked out · report sent</p>
        <ul className="flex flex-wrap justify-center gap-2 text-base">
          {SEND_STEPS.map((s) => (
            <li key={s} className="inline-flex items-center gap-1 rounded-full bg-muted px-3 py-1">
              <span>{STEP_LABELS[s]} ✓</span>
            </li>
          ))}
        </ul>
        <Button className="h-12 w-full text-base" render={<Link href="/my" />}>
          Back to Today
        </Button>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-4 text-base">
      <div className="flex flex-col gap-2 rounded-xl border bg-card p-4">
        <p className="font-semibold">Summary</p>
        <p className="text-muted-foreground">
          {finishedCount} finished · {startedCount} in progress · {photoCountTotal}{' '}
          {photoCountTotal === 1 ? 'photo' : 'photos'} · {hours} h
        </p>
        <p className="break-words whitespace-pre-wrap">{workDone}</p>
        {teamNote.trim() ? (
          <p className="break-words whitespace-pre-wrap text-muted-foreground">Team note: {teamNote}</p>
        ) : null}
      </div>

      {hasStartedSending ? (
        <ul aria-label="Send progress" className="flex flex-col gap-2 rounded-xl border bg-card p-4">
          {SEND_STEPS.map((s) => {
            const st = stepStates[s]
            return (
              <li key={s} data-send-step={s} data-step-state={st} className="flex items-center gap-2.5">
                {st === 'done' ? (
                  <CheckCircle2 className="size-5 shrink-0 text-primary" aria-hidden />
                ) : st === 'running' ? (
                  <Loader2 className="size-5 shrink-0 animate-spin text-primary" aria-hidden />
                ) : st === 'error' ? (
                  <XCircle className="size-5 shrink-0 text-destructive" aria-hidden />
                ) : (
                  <Circle className="size-5 shrink-0 text-muted-foreground" aria-hidden />
                )}
                <span className={st === 'error' ? 'font-semibold text-destructive' : 'font-medium'}>
                  {STEP_LABELS[s]} {st === 'done' ? '✓' : st === 'error' ? 'failed' : ''}
                </span>
              </li>
            )
          })}
        </ul>
      ) : null}

      {offlineError ? (
        <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-destructive">
          {offlineError}
        </p>
      ) : null}

      {failedError ? (
        <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-destructive">
          {failedError}
        </p>
      ) : null}

      <Button type="button" className="h-12 w-full text-base" disabled={sending} onClick={onSend}>
        {sending ? 'Sending…' : failedError ? 'Try again' : 'Send and check out'}
      </Button>
    </div>
  )
}
