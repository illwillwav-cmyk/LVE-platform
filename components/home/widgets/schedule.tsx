'use client'
// Office home widget: the crew's week (Mon–Sun, Arizona days), techs and supervisors down the side.
import { useQuery } from '@tanstack/react-query'
import Link from 'next/link'
import { useState } from 'react'
import { CARD, HEADING, PlaceholderRows } from '@/components/home/widgets/placeholder-rows'
import { LoadError } from '@/components/load-error'
import { useNow } from '@/components/tech/check-in-card'
import { CONTROL } from '@/components/home/widgets/placeholder-rows'
import { Button } from '@/components/ui/button'
import { fetchTeamWeek, teamWeekKey, weekStartOf } from '@/lib/dashboard'
import { addCalendarDays, formatDayShort } from '@/lib/home'
import { createClient } from '@/lib/supabase/client'

export function ScheduleWidget() {
  // weeks from this one, so the shown week moves on at midnight Sunday with the clock
  const [offset, setOffset] = useState(0)
  const weekStart = addCalendarDays(weekStartOf(useNow()), offset * 7)
  const q = useQuery({ queryKey: teamWeekKey(weekStart), queryFn: () => fetchTeamWeek(createClient(), weekStart), refetchInterval: 60_000 })
  const step = (weeks: number) => setOffset((o) => o + weeks)
  return (
    <section aria-labelledby="schedule-heading" className={CARD}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="schedule-heading" className={HEADING}>Team schedule</h2>
        <div className="flex items-center gap-1">
          <Button variant="outline" size="sm" className={CONTROL} aria-label="Last week" onClick={() => step(-1)}>‹</Button>
          <span className="text-sm tabular-nums" data-testid="schedule-week">Week of {formatDayShort(weekStart)}</span>
          <Button variant="outline" size="sm" className={CONTROL} aria-label="Next week" onClick={() => step(1)}>›</Button>
        </div>
      </div>
      {q.isPending ? <PlaceholderRows count={3} /> : q.isError ? <LoadError what="the team schedule" onRetry={() => q.refetch()} /> :
        q.data.rows.length === 0 ? <p className="text-sm text-muted-foreground">No techs or supervisors yet.</p> : (
          // The week scrolls sideways inside this box on a narrow screen; the page never does.
          <div className="overflow-x-auto">
            <table className="w-full min-w-[40rem] table-fixed border-collapse text-xs">
              <thead>
                <tr>
                  <th scope="col" className="w-28 p-1 text-left font-medium text-muted-foreground"><span className="sr-only">Person</span></th>
                  {q.data.days.map((d) => <th key={d} scope="col" className="p-1 text-left font-medium text-muted-foreground">{formatDayShort(d)}</th>)}
                </tr>
              </thead>
              <tbody>
                {q.data.rows.map((r) => (
                  <tr key={r.userId} className="border-t" data-schedule-person={r.name}>
                    <th scope="row" className="truncate p-1 text-left font-medium">{r.name}</th>
                    {r.cells.map((c) => (
                      <td key={c.day} data-day={c.day} className={`p-1 align-top ${c.free ? 'bg-muted/60 text-muted-foreground' : ''}`}>
                        {c.free ? 'Free' : c.visits.map((v, i) => (
                          <Link key={i} href={`/jobs/${v.jobId}`} className={`${CONTROL} block rounded px-0.5 py-0.5 hover:bg-muted max-md:flex max-md:items-center max-md:gap-1`}>
                            <span className="font-medium">{v.label}</span> <span className="text-muted-foreground">{v.time}</span>
                          </Link>
                        ))}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
    </section>
  )
}
