'use client'

import { useQuery } from '@tanstack/react-query'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { Suspense, useState } from 'react'
import { TimeEntryDialog, type EntryTarget } from '@/components/job/time-entry-dialog'
import { EntryLine } from '@/components/job/time-on-site'
import { LoadError } from '@/components/load-error'
import { useNow } from '@/components/tech/check-in-card'
import { Button } from '@/components/ui/button'
import { jobLabel } from '@/lib/job-common'
import { createClient } from '@/lib/supabase/client'
import { clock, dayName, dayTimeKey, entryHours, fetchDayTime, hoursText, localDay, type DayEntry } from '@/lib/time'

const JobLink = ({ job }: { job: DayEntry['job'] }) => (
  <Link className="font-mono underline max-sm:py-2" href={`/jobs/${job.id}?tab=field-log`} title={job.title}>{jobLabel(job.job_number, job.phase_no)}</Link>
)

// Every tech's check-ins for one day, on this device's calendar. The day lives in ?day=YYYY-MM-DD; none = today.
function TimeDay() {
  const router = useRouter()
  const asked = useSearchParams().get('day') ?? ''
  const now = useNow()
  const [today] = useState(() => localDay(new Date().toISOString()))
  const day = /^\d{4}-\d{2}-\d{2}$/.test(asked) && !Number.isNaN(new Date(`${asked}T00:00`).getTime()) ? asked : today
  const go = (d: string) => router.replace(d === today ? '/time' : `/time?day=${d}`, { scroll: false })
  const step = (days: number) => {
    const d = new Date(`${day}T00:00`)
    d.setDate(d.getDate() + days)
    go(localDay(d.toISOString()))
  }
  const load = useQuery({ queryKey: dayTimeKey(day), queryFn: () => fetchDayTime(createClient(), day), refetchInterval: 15_000 })
  const [target, setTarget] = useState<EntryTarget | null>(null)

  const techs = new Map<string, DayEntry[]>()
  for (const e of load.data?.entries ?? []) techs.set(e.user_id, [...(techs.get(e.user_id) ?? []), e])
  const groups = [...techs.values()].sort((a, b) => a[0].user_name.localeCompare(b[0].user_name))

  return (
    <div className="flex max-w-3xl flex-col gap-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="mr-2 text-xl font-semibold">Time</h1>
        <Button variant="outline" size="sm" onClick={() => step(-1)}>Previous day</Button>
        <input type="date" aria-label="Day" className="h-8 rounded-md border bg-background px-2 text-sm" value={day} onChange={(e) => e.target.value && go(e.target.value)} />
        <Button variant="outline" size="sm" onClick={() => step(1)}>Next day</Button>
        <Button size="sm" onClick={() => setTarget({})}>Add time</Button>
      </div>
      {!load.data ? (load.isError ? <LoadError what="the time entries" onRetry={() => load.refetch()} /> : <p className="text-muted-foreground">Loading…</p>) : (
        <>
          {load.data.notCheckedOut.length > 0 && (
            <section role="status" className="flex flex-col gap-1 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-amber-900">
              <h2 className="font-medium">Not checked out</h2>
              <ul className="flex flex-col">
                {load.data.notCheckedOut.map((e) => (
                  <li key={e.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1">
                    <span className="min-w-0 font-medium break-words">{e.user_name}</span>
                    <JobLink job={e.job} />
                    <span>since {dayName(e.started_at)} {clock(e.started_at)}</span>
                    <Button variant="outline" size="sm" className="ml-auto" onClick={() => setTarget({ entry: e })}>Fix</Button>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {groups.length === 0 && <p className="text-muted-foreground">Nobody checked in on this day.</p>}
          {groups.map((entries) => (
            <section key={entries[0].user_id} className="flex flex-col rounded-md border px-3 py-2">
              <h2 className="flex flex-wrap justify-between gap-x-3 font-medium">
                <span className="min-w-0 break-words">{entries[0].user_name}</span>
                <span className="tabular-nums">{hoursText(entries.reduce((sum, e) => sum + entryHours(e, now), 0))} on site</span>
              </h2>
              <ul className="flex flex-col">
                {entries.map((e) => <EntryLine key={e.id} entry={e} now={now} lead={<JobLink job={e.job} />} onEdit={() => setTarget({ entry: e })} />)}
              </ul>
            </section>
          ))}
        </>
      )}
      <TimeEntryDialog target={target} onClose={() => setTarget(null)} />
    </div>
  )
}

export default function TimePage() {
  // The day is read from the query string, which a prerendered page only has in the browser.
  return (
    <Suspense fallback={<p className="text-sm text-muted-foreground">Loading…</p>}>
      <TimeDay />
    </Suspense>
  )
}
