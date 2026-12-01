'use client'

import { useId } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { elapsedLabel, leftAtProblem, localDay, MAX_ENTRY_HOURS, type TimeEntry } from '@/lib/time'

const pad = (n: number) => String(n).padStart(2, '0')
const localInput = (d: Date) => `${localDay(d.toISOString())}T${pad(d.getHours())}:${pad(d.getMinutes())}`

export function SlideTime({
  openEntry,
  now,
  leftAt,
  onChangeLeftAt,
}: {
  openEntry: TimeEntry | null
  now: Date
  leftAt: string | null
  onChangeLeftAt: (v: string | null) => void
}) {
  const uid = useId()
  const earlier = leftAt !== null

  if (!openEntry) {
    return (
      <div className="flex flex-col gap-2 text-base">
        <p className="text-muted-foreground">You are not checked in on this job right now.</p>
      </div>
    )
  }

  const start = new Date(openEntry.started_at)
  const latest = new Date(Math.min(now.getTime(), start.getTime() + MAX_ENTRY_HOURS * 3_600_000))
  const problem = earlier && leftAt ? leftAtProblem(openEntry, new Date(leftAt), now) : null

  return (
    <div className="flex flex-col gap-4 text-base">
      <div className="rounded-xl border bg-muted/40 p-3.5">
        <p className="text-muted-foreground">Time on site</p>
        <p className="text-lg font-semibold text-primary">{elapsedLabel(openEntry.started_at, now)}</p>
      </div>

      <div className="flex flex-col gap-2">
        <Button
          type="button"
          variant={!earlier ? 'default' : 'outline'}
          aria-pressed={!earlier}
          className="h-12 w-full justify-start px-4 text-base"
          onClick={() => onChangeLeftAt(null)}
        >
          Leaving now
        </Button>
        <Button
          type="button"
          variant={earlier ? 'default' : 'outline'}
          aria-pressed={earlier}
          className="h-12 w-full justify-start px-4 text-base"
          onClick={() => onChangeLeftAt(localInput(latest))}
        >
          I left earlier…
        </Button>
      </div>

      {earlier ? (
        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${uid}-left`} className="font-semibold">
            When did you leave?
          </label>
          <Input
            id={`${uid}-left`}
            type="datetime-local"
            value={leftAt ?? ''}
            min={localInput(start)}
            max={localInput(latest)}
            onChange={(e) => onChangeLeftAt(e.target.value)}
            className="h-11 text-base md:text-base"
          />
          {problem ? (
            <p role="alert" className="text-destructive">
              {problem}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
