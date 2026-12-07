'use client'

import { cn } from 'cn'
import { useQuery } from '@tanstack/react-query'
import { AlertTriangle } from 'lucide-react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { Suspense, useState } from 'react'
import { TimeEntryDialog, type EntryTarget } from '@/components/job/time-entry-dialog'
import { EntryLine } from '@/components/job/time-on-site'
import { LoadError } from '@/components/load-error'
import { useNow } from '@/components/tech/check-in-card'
import { Button } from '@/components/ui/button'
import { MonoId, ROW_EDGE } from '@/components/ui/status-chip'
import { CARD_BODY, CARD_COUNT, CARD_FRAME, CARD_ROW, CARD_ROWS, EmptyState, PageHead, StudioCard, StudioPage, TOUCH } from '@/components/ui/studio-page'
import { addCalendarDays, phoenixToday } from '@/lib/az-clock'
import { jobLabel } from '@/lib/job-common'
import { createClient } from '@/lib/supabase/client'
import { clock, dayName, dayTimeKey, entryHours, fetchDayTime, hoursText, type DayEntry } from '@/lib/time'

const JobLink = ({ job }: { job: DayEntry['job'] }) => (
  <Link className={`inline-flex items-center rounded-md hover:opacity-80 ${TOUCH}`} href={`/jobs/${job.id}?tab=field-log`} title={job.title}><MonoId>{jobLabel(job.job_number, job.phase_no)}</MonoId></Link>
)

// Every tech's check-ins for one Arizona day. The day lives in ?day=YYYY-MM-DD; none = today.
function TimeDay() {
  const router = useRouter()
  const asked = useSearchParams().get('day') ?? ''
  const now = useNow()
  const [today] = useState(phoenixToday)
  const day = /^\d{4}-\d{2}-\d{2}$/.test(asked) && !Number.isNaN(new Date(`${asked}T00:00`).getTime()) ? asked : today
  const go = (d: string) => router.replace(d === today ? '/time' : `/time?day=${d}`, { scroll: false })
  const step = (days: number) => go(addCalendarDays(day, days))
  const load = useQuery({ queryKey: dayTimeKey(day), queryFn: () => fetchDayTime(createClient(), day), refetchInterval: 15_000 })
  const [target, setTarget] = useState<EntryTarget | null>(null)

  const techs = new Map<string, DayEntry[]>()
  for (const e of load.data?.entries ?? []) techs.set(e.user_id, [...(techs.get(e.user_id) ?? []), e])
  const groups = [...techs.values()].sort((a, b) => a[0].user_name.localeCompare(b[0].user_name))

  return (
    <div className="flex max-w-3xl flex-col gap-3 text-sm">
      {/* Noon in Phoenix: a bare YYYY-MM-DD parses as UTC midnight, which is the day before in Arizona. */}
      <PageHead eyebrow={dayName(`${day}T12:00:00-07:00`)} title="Time" actions={<>
        {/* Day stepping stays one row on a phone; Add time wraps below it. */}
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" aria-label="Previous day" className="bg-surface max-lg:min-h-11!" onClick={() => step(-1)}>
            <span className="sm:hidden">‹ Prev</span><span className="max-sm:hidden">Previous day</span></Button>
          <input type="date" aria-label="Day" className="h-8 min-w-0 rounded-md border border-line bg-surface px-2 text-sm max-lg:h-11 pointer-coarse:h-11" value={day} onChange={(e) => e.target.value && go(e.target.value)} />
          <Button variant="outline" size="sm" aria-label="Next day" className="bg-surface max-lg:min-h-11!" onClick={() => step(1)}>
            <span className="sm:hidden">Next ›</span><span className="max-sm:hidden">Next day</span></Button>
        </div>
        <Button size="sm" className="max-lg:min-h-11!" onClick={() => setTarget({})}>Add time</Button>
      </>} />
      {!load.data ? (load.isError ? <LoadError what="the time entries" onRetry={() => load.refetch()} /> : <p className={cn(CARD_FRAME, CARD_BODY, 'text-ink-muted')}>Loading…</p>) : (
        <>
          {load.data.notCheckedOut.length > 0 && (
            <div role="status">
              <StudioCard title={<span className="flex items-center gap-1.5"><AlertTriangle className="size-4 text-status-prog-ink" aria-hidden />Not checked out</span>}
                count={load.data.notCheckedOut.length}>
                <ul className={CARD_ROWS}>
                  {load.data.notCheckedOut.map((e) => (
                    <li key={e.id} className={cn(CARD_ROW, ROW_EDGE.prog, 'flex-wrap gap-y-1')}>
                      <span className="min-w-0 font-semibold break-words text-ink">{e.user_name}</span>
                      <JobLink job={e.job} />
                      <span className="text-ink2">since {dayName(e.started_at)} {clock(e.started_at)}</span>
                      <Button variant="outline" size="sm" className={cn('ml-auto', TOUCH)} onClick={() => setTarget({ entry: e })}>Fix</Button>
                    </li>
                  ))}
                </ul>
              </StudioCard>
            </div>
          )}
          {groups.length === 0 && <StudioCard title="Check-ins" count={0}><EmptyState>Nobody checked in on this day.</EmptyState></StudioCard>}
          {groups.map((entries) => (
            <StudioCard key={entries[0].user_id} title={entries[0].user_name}
              actions={<span className={CARD_COUNT}>{hoursText(entries.reduce((sum, e) => sum + entryHours(e, now), 0))} on site</span>}>
              <ul className={CARD_ROWS}>
                {entries.map((e) => <EntryLine key={e.id} entry={e} now={now} lead={<JobLink job={e.job} />} onEdit={() => setTarget({ entry: e })} className="border-b-0 py-2.5 pr-4 pl-[18px]" />)}
              </ul>
            </StudioCard>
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
    <StudioPage>
      <Suspense fallback={<p className="text-sm text-ink-muted">Loading…</p>}>
        <TimeDay />
      </Suspense>
    </StudioPage>
  )
}
