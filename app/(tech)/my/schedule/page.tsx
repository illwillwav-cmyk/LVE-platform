'use client'

import { useQuery } from '@tanstack/react-query'
import Link from 'next/link'
import { LoadError } from '@/components/load-error'
import { LargeTitle } from '@/components/tech/ui/large-title'
import { meQuery } from '@/components/tech/check-in-card'
import { Badge } from '@/components/ui/badge'
import { jobLabel } from '@/lib/job-common'
import { addDaysKey, fetchMySchedules, formatTimeRange, mySchedulesKey, SCHEDULE_STATUSES, scheduleStatusTone, toLocalDateKey } from '@/lib/schedule'
import { useViewAs } from '@/components/view-as/context'
import { createClient } from '@/lib/supabase/client'

// The tech's visits for the next two weeks, by day.
export default function MySchedulePage() {
  const { data: me } = useQuery(meQuery)
  const who = useViewAs()?.id ?? me   // viewing as a tech: their visits
  const load = useQuery({ queryKey: mySchedulesKey, queryFn: () => fetchMySchedules(createClient(), who!), enabled: !!who, staleTime: 60_000 })
  const last = addDaysKey(toLocalDateKey(new Date()), 13)
  const days = new Map<string, NonNullable<typeof load.data>>()
  for (const v of load.data ?? []) {
    const day = toLocalDateKey(new Date(v.starts_at))
    if (day > last) continue
    days.set(day, [...(days.get(day) ?? []), v])
  }

  return (
    <div className="flex flex-col gap-4 text-base">
      <LargeTitle eyebrow="Next two weeks" title="My schedule" />
      {/* A failed refresh over the copy kept on the phone still shows that copy, and says so. */}
      {load.isError ? <LoadError phone saved={Boolean(load.data)} what="your schedule" onRetry={() => load.refetch()} /> : null}
      {!load.data ? (load.isError ? null : <p className="text-ink-muted">Loading…</p>)
        : days.size === 0 ? <p className="text-ink-muted">Nothing scheduled in the next two weeks.</p>
        : [...days].map(([day, visits]) => (
          <section key={day} className="flex flex-col gap-2">
            <h2 className="font-semibold">
              {new Date(visits[0].starts_at).toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric' })}
            </h2>
            <ul className="flex flex-col gap-2">
              {visits.map((v) => (
                <li key={v.id}>
                  <Link href={`/my/jobs/${v.job_id}`} className="flex min-h-11 flex-col gap-0.5 rounded-lg border p-3">
                    <span className="flex items-baseline justify-between gap-2">
                      <span className="font-medium">{v.all_day ? 'All day' : formatTimeRange(v.starts_at, v.ends_at)}</span>
                      <Badge variant="outline" className={`h-auto text-base ${scheduleStatusTone(v.status)}`}>
                        {SCHEDULE_STATUSES.find((s) => s.value === v.status)?.label ?? v.status}
                      </Badge>
                    </span>
                    <span className="break-words">
                      {v.job && <span className="font-mono text-ink-muted">{jobLabel(v.job.job_number, v.job.phase_no)} </span>}
                      {v.title || v.job?.title || 'Scheduled visit'}
                    </span>
                    {v.job?.site_address && <span className="text-ink-muted break-words">{v.job.site_address}</span>}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
    </div>
  )
}
