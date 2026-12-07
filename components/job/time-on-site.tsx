'use client'

// The office's view of time on site for one job: a row per tech per day beside the hours their reports claim.
// Drawn inside the Field log, a file the tech's screens share, so nothing here may import a money module.
// Hours only: no rate, cost or money figure belongs here.
import { cn } from 'cn'
import { useQuery } from '@tanstack/react-query'
import { MapPin } from 'lucide-react'
import { Fragment, useState, type ReactNode } from 'react'
import { jobTaskTitlesQuery, TimeEntryDialog, type EntryTarget } from '@/components/job/time-entry-dialog'
import { LoadError } from '@/components/load-error'
import { useNow } from '@/components/tech/check-in-card'
import { Button } from '@/components/ui/button'
import { azMidnight } from '@/lib/az-clock'
import type { ReportRow } from '@/lib/field-log'
import { createClient } from '@/lib/supabase/client'
import { clock, dayName, dayRows, entryHours, fetchJobTime, hoursText, isStale, jobTimeKey, mapsLink, officeTag, type TimeEntry } from '@/lib/time'

const amber = 'text-amber-700'

// One visit: in, out, hours, GPS pin(s), what it was for, and the same tags the tech reads.
export function EntryLine({ entry, now, lead, task, onEdit, className }: { entry: TimeEntry; now: Date; lead?: ReactNode; task?: string; onEdit?: () => void; className?: string }) {
  const stale = isStale(entry, now)
  const inUrl = mapsLink(entry.checkin_lat, entry.checkin_lng)
  const outUrl = mapsLink(entry.checkout_lat, entry.checkout_lng)
  return (
    <li className={cn('flex flex-wrap items-center gap-x-3 gap-y-1 border-b py-1 last:border-b-0', className)}>
      {lead}
      <span className="tabular-nums">
        {clock(entry.started_at)} to{' '}
        {entry.ended_at ? clock(entry.ended_at) : <span className={stale ? amber : undefined}>{stale ? 'not checked out' : 'on site now'}</span>}
      </span>
      <span className="tabular-nums">{hoursText(entryHours(entry, now))}</span>
      {inUrl ? (
        <a
          href={inUrl}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 text-xs text-primary underline"
          title={`Clock-in GPS (${entry.checkin_lat}, ${entry.checkin_lng})`}
        >
          <MapPin className="h-3.5 w-3.5" />
          In GPS{entry.checkin_accuracy_m != null ? ` ±${Math.round(entry.checkin_accuracy_m)}m` : ''}
        </a>
      ) : entry.checkin_location_status && entry.checkin_location_status !== 'ok' ? (
        <span className="text-xs text-amber-700">No GPS ({entry.checkin_location_status})</span>
      ) : null}
      {outUrl && (
        <a
          href={outUrl}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 text-xs text-ink-muted underline"
          title={`Clock-out GPS (${entry.checkout_lat}, ${entry.checkout_lng})`}
        >
          <MapPin className="h-3.5 w-3.5" />
          Out GPS
        </a>
      )}
      {task && <span className="min-w-0 break-words">{task}</span>}
      {[entry.end_was_entered && 'time entered later', officeTag(entry)].filter(Boolean)
        .map((tag) => <span key={tag as string} className="min-w-0 break-words text-ink-muted">{tag}</span>)}
      {onEdit && <Button variant="outline" size="sm" className="ml-auto" onClick={onEdit}>Edit</Button>}
    </li>
  )
}

// correct: false for a supervisor, who reads everyone's time and corrects none of it.
export function TimeOnSite({ jobId, reports, readOnly, correct = true }: { jobId: string; reports: ReportRow[]; readOnly: boolean; correct?: boolean }) {
  const now = useNow()
  const time = useQuery({ queryKey: jobTimeKey(jobId), queryFn: () => fetchJobTime(createClient(), jobId), refetchInterval: 15_000 })
  const { data: tasks } = useQuery(jobTaskTitlesQuery(jobId))
  const [open, setOpen] = useState<string | null>(null)
  const [target, setTarget] = useState<EntryTarget | null>(null)
  const rows = time.data && dayRows(time.data, reports, now)
  const sum = (hours: number[]) => hoursText(hours.reduce((a, b) => a + b, 0))

  return (
    <section className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="font-medium">Time on site</h2>
        {/* a cancelled job takes no new time; an entry already on it can still be corrected */}
        {!readOnly && <Button variant="outline" size="sm" onClick={() => setTarget({ jobId })}>Add time</Button>}
      </div>
      <p className="font-medium">{rows ? `${sum(rows.map((r) => r.onSite))} on site · ` : ''}{sum(reports.map((r) => r.hours))} reported</p>
      {time.isError && !rows && <LoadError what="the time on site" onRetry={() => time.refetch()} />}
      {rows && rows.length > 0 && (
        // A table from tablet width up; on a phone each row is a card, by CSS alone, like the jobs list.
        <table className="w-full max-sm:block sm:[&_td]:px-1.5 sm:[&_th]:px-1.5">
          <thead className="max-sm:hidden">
            <tr className="border-b text-left whitespace-nowrap text-ink-muted">
              <th className="py-1">Day</th><th>Tech</th><th className="text-right">On site</th><th className="text-right">Reported</th><th /><th />
            </tr>
          </thead>
          <tbody className="max-sm:flex max-sm:flex-col max-sm:gap-2">
            {rows.map((r) => {
              const key = `${r.day} ${r.userId}`
              const marks = [r.stale ? 'not checked out' : r.open && 'on site now', r.differs && 'differs from time on site'].filter(Boolean) as string[]
              return (
                <Fragment key={key}>
                  <tr className="border-b max-sm:grid max-sm:grid-cols-2 max-sm:items-center max-sm:gap-x-3 max-sm:gap-y-1 max-sm:rounded-md max-sm:border max-sm:p-3">
                    <td className="py-1 whitespace-nowrap">{dayName(azMidnight(r.day).toISOString())}</td>
                    <td className="break-words max-sm:text-right max-sm:font-medium">{r.userName}</td>
                    <td className="text-right tabular-nums max-sm:text-left max-sm:after:content-['_on_site']">{hoursText(r.onSite)}</td>
                    <td className="text-right tabular-nums max-sm:after:content-['_reported'] max-sm:empty:hidden">{r.reported !== null && hoursText(r.reported)}</td>
                    <td className="max-sm:col-span-2 max-sm:empty:hidden">
                      {marks.map((m) => <span key={m} className={`mr-2 ${m === 'on site now' ? 'text-ink-muted' : amber}`}>{m}</span>)}
                    </td>
                    <td className="text-right max-sm:col-span-2 max-sm:text-left">
                      {r.entries.length > 0 && (
                        <Button variant="ghost" size="sm" aria-expanded={open === key} onClick={() => setOpen(open === key ? null : key)}>
                          {open === key ? 'Hide' : 'Show'} {r.entries.length === 1 ? '1 visit' : `${r.entries.length} visits`}
                        </Button>
                      )}
                    </td>
                  </tr>
                  {open === key && (
                    <tr className="max-sm:block">
                      <td colSpan={6} className="max-sm:block">
                        <ul className="flex flex-col pl-2">
                          {r.entries.map((e) => (
                            <EntryLine key={e.id} entry={e} now={now} task={tasks?.find((t) => t.id === e.task_id)?.title} onEdit={correct ? () => setTarget({ entry: e }) : undefined} />
                          ))}
                        </ul>
                      </td>
                    </tr>
                  )}
                </Fragment>
              )
            })}
          </tbody>
        </table>
      )}
      <TimeEntryDialog target={target} onClose={() => setTarget(null)} />
    </section>
  )
}
