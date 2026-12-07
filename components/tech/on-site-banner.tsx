'use client'

import { useQuery } from '@tanstack/react-query'
import Link from 'next/link'
import { clock, dayName, LeftAtPicker, meQuery, useCheckOut, useJobName, useMyOpenEntry, useNow } from '@/components/tech/check-in-card'
import { Button } from '@/components/ui/button'
import { CLOCK_WRONG, elapsedLabel, isStale } from '@/lib/time'

// Where the tech (or a supervisor, in the field app) is checked in, on their home screen. Nothing when they are not.
// `nowJobId`: the job the home screen's visit card already shows as On site now; then only a stale check-in shows here.
export function OnSiteBanner({ jobHref = (id: string) => `/my/jobs/${id}`, nowJobId }: { jobHref?: (jobId: string) => string; nowJobId?: string }) {
  const now = useNow()
  const { data: me } = useQuery(meQuery)
  const { data: entry } = useMyOpenEntry(me)
  const job = useJobName(entry?.job_id)
  const out = useCheckOut()
  if (!entry || !job) return null

  const { mine, name } = job   // mine is false when they were taken off the job or it was cancelled; they can still check out
  const href = jobHref(entry.job_id)
  const stale = isStale(entry, now)
  const problem = out.problemFor(entry.id)
  const clockWrong = problem === CLOCK_WRONG
  if (!stale && !problem && entry.job_id === nowJobId) return null
  const text = stale
    ? `You did not check out of ${name} on ${dayName(entry.started_at)}.`
    : `On site at ${name} since ${clock(entry.started_at)} · ${elapsedLabel(entry.started_at, now)}`

  return (
    <div className="flex flex-col gap-2 rounded-lg border-2 border-primary p-3">
      <div className="flex flex-wrap items-center gap-2">
        {mine && !stale
          ? <Link href={href} className="flex min-h-11 min-w-0 flex-1 basis-40 items-center font-medium break-words">{text}</Link>
          : <p className="min-w-0 flex-1 basis-40 font-medium break-words">{text}</p>}
        {!stale ? (
          <Button className="h-11 px-4 text-base" disabled={out.pending} onClick={() => out.tap(entry.id)}>{out.pending ? 'Checking out…' : 'Check out'}</Button>
        ) : mine && (
          <Link href={href} className="flex h-11 items-center rounded-lg border px-4 font-medium hover:bg-muted">Fix it</Link>
        )}
      </div>
      {problem && !clockWrong && (
        <p role="alert" className="flex flex-wrap items-center gap-2 text-destructive">
          <span className="min-w-0 break-words">{problem}</span>
          <Button variant="outline" className="h-11 px-4 text-base" onClick={() => out.tap(entry.id)}>Retry</Button>
        </p>
      )}
      {/* The job is no longer theirs, so there is no job page to fix it on: the picker is right here. */}
      {((stale && !mine) || clockWrong) && <LeftAtPicker entry={entry} message={clockWrong ? CLOCK_WRONG : undefined} />}
    </div>
  )
}
