'use client'

import { useQuery } from '@tanstack/react-query'
import { CalendarDays, ChevronRight, Clock, Phone } from 'lucide-react'
import Link from 'next/link'
import { DirectionsButton } from '@/components/tech/before-you-go'
import { CheckInButton } from '@/components/tech/check-in-card'
import { TechCard } from '@/components/tech/ui/card'
import { SECTION_LABEL } from '@/components/tech/ui/large-title'
import { Button } from '@/components/ui/button'
import { jobLabel } from '@/lib/job-common'
import { formatShortTime } from '@/lib/schedule'
import { createClient } from '@/lib/supabase/client'
import { fetchVisitCrew, visitCrewKey, type MyJobCard } from '@/lib/tech'
import { elapsedLabel, type TimeEntry } from '@/lib/time'
import type { TodayCard } from '@/lib/today'

// Crew-safe: no money import. The tech's Today sections (Studio look): the visit card, grouped visit rows, other jobs.
// /my lays them out in one column (two from 1024 px); the job page's left column uses TodayLists, compact.

const when = (c: TodayCard) => (c.allDay ? 'All day' : c.startsAt ? formatShortTime(c.startsAt) : 'Today')

// The white grouped list with hairline rows (the mockup's .ig / .ir).
export const GROUPED = 'flex flex-col overflow-hidden rounded-[14px] border border-line bg-surface shadow-card [&>li+li]:border-t [&>li+li]:border-line'
export const ICON_TILE = 'grid size-[30px] shrink-0 place-items-center rounded-lg bg-navy-50 text-navy'

export function Section({ title, children, className }: { title: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={`flex flex-col gap-2 text-base ${className ?? ''}`}>
      <h2 className={SECTION_LABEL}>{title}</h2>
      {children}
    </section>
  )
}

// A visit as one 52 px row: calendar tile (or its stop number), "J-1007 · 7:00am", title, chevron.
function VisitLink({ card, activeJobId, stop }: { card: TodayCard; activeJobId?: string; stop?: number }) {
  return (
    <Link
      href={`/my/jobs/${card.jobId}`}
      aria-current={activeJobId === card.jobId ? 'true' : undefined}
      className="flex min-h-[52px] items-center gap-3 px-4 py-2 hover:bg-sunken focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none aria-[current=true]:bg-navy-50"
    >
      <span aria-hidden className={ICON_TILE}>{stop ? <b>{stop}</b> : <CalendarDays className="size-4" />}</span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="font-semibold">
          <span className="font-mono">{card.jobLabel}</span> · {when(card)}
        </span>
        <span className="break-words text-ink-muted">{card.title}</span>
      </span>
      <ChevronRight className="size-5 shrink-0 text-ink-muted" aria-hidden />
    </Link>
  )
}

export function VisitList({ title, cards, activeJobId, className }: { title: string; cards: TodayCard[]; activeJobId?: string; className?: string }) {
  if (cards.length === 0) return null
  return (
    <Section title={title} className={className}>
      <ul className={GROUPED}>
        {cards.map((c) => <li key={c.jobId}><VisitLink card={c} activeJobId={activeJobId} /></li>)}
      </ul>
    </Section>
  )
}

// The visit card (mockup .visit): time and job, title, address, then Check in (or End my day once checked in here),
// Directions and Open job, and Call when the contact has a phone.
export function NowCard({ card, me, openEntry, now, compact = false, className }: {
  card: TodayCard; me: string | undefined; openEntry: TimeEntry | null | undefined; now: Date; compact?: boolean; className?: string
}) {
  const line = card.current && openEntry
    ? `On site ${elapsedLabel(openEntry.started_at, now)}`
    : card.allDay ? 'All day'
      : card.startsAt ? `${formatShortTime(card.startsAt)}${card.endsAt ? ` – ${formatShortTime(card.endsAt)}` : ''}` : 'Today'
  return (
    <Section title={card.current ? 'On site now' : 'Now'} className={className}>
      <div className="overflow-hidden rounded-2xl border border-line bg-surface shadow-card">
        <Link href={`/my/jobs/${card.jobId}`} className="flex min-h-11 flex-col gap-1.5 border-l-4 border-l-navy py-3.5 pr-4 pl-[14px] hover:bg-sunken/60">
          <span className="flex items-center gap-1.5 text-ink-muted">
            <Clock className="size-4 shrink-0" aria-hidden />
            <span>{line} · <span className="font-mono">{card.jobLabel}</span></span>
          </span>
          <span className="text-[19px] leading-tight font-semibold tracking-[-.02em] break-words">{card.title}</span>
          {card.address ? <span className="break-words text-ink2">{card.address}</span> : null}
          {card.contact && !card.phone ? <span className="break-words text-ink-muted">{card.contact}</span> : null}
          {card.scheduleId && me && !compact ? <Crew scheduleId={card.scheduleId} /> : null}
        </Link>
        {!compact ? <VisitNotes card={card} className="mx-4 mb-3" /> : null}
        {!compact ? (
          <div className="grid grid-cols-2 gap-2 px-4 pb-4">
            {card.current ? (
              // The real check-out flow (daily report, photos), not a bare check-out. Hidden in View as (no `me`).
              me ? (
                <Button className="col-span-2 h-[54px] rounded-xl bg-status-done-50 text-base font-semibold text-status-done-ink hover:bg-status-done-50/80"
                  render={<Link href={`/my/jobs/${card.jobId}?sheet=checkout`} />}>
                  End my day
                </Button>
              ) : null
            ) : me && openEntry === null ? (
              <div className="col-span-2 [&_button]:h-[54px] [&_button]:rounded-xl [&_button]:font-semibold">
                <CheckInButton jobId={card.jobId} userId={me} />
              </div>
            ) : null}
            {card.address ? <DirectionsButton address={card.address} className="h-[50px] rounded-xl font-semibold" /> : null}
            <Button variant="secondary" className={`h-[50px] rounded-xl text-base font-semibold ${card.address ? '' : 'col-span-2'}`}
              render={<Link href={`/my/jobs/${card.jobId}`} />}>
              Open job
            </Button>
            {card.phone ? (
              <Button variant="secondary" className="col-span-2 h-[50px] gap-1.5 rounded-xl text-base font-semibold" render={<a href={`tel:${card.phone}`} />}>
                <Phone className="size-4" aria-hidden />
                Call
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>
    </Section>
  )
}

// The office's visit label and dispatch notes (gate code, lift, what to bring). Nothing when they left neither.
export function VisitNotes({ card, className = '' }: { card: Pick<TodayCard, 'visitLabel' | 'notes'>; className?: string }) {
  if (!card.visitLabel && !card.notes) return null
  return (
    <div role="note" aria-label="Notes from the office" className={`flex flex-col gap-0.5 rounded-lg bg-navy-50 px-3 py-2 text-base text-ink ${className}`}>
      <p className="text-sm font-semibold text-ink-muted">From the office</p>
      {card.visitLabel ? <p className="font-semibold break-words">{card.visitLabel}</p> : null}
      {card.notes ? <p className="break-words whitespace-pre-wrap">{card.notes}</p> : null}
    </div>
  )
}

// Who else is on this visit: their initials and "with Devon · Luis". Nothing when it is just me.
function Crew({ scheduleId }: { scheduleId: string }) {
  const crew = useQuery({ queryKey: visitCrewKey(scheduleId), queryFn: () => fetchVisitCrew(createClient(), scheduleId), staleTime: 10 * 60_000 })
  if (!crew.data?.length) return null
  return (
    <span className="mt-1 flex items-center gap-3">
      <span aria-hidden className="flex">
        {crew.data.slice(0, 4).map((c, i) => (
          <span key={i} className="-mr-1.5 grid size-8 place-items-center rounded-full border-2 border-surface bg-navy-50 text-sm font-bold text-navy">{c.initials}</span>
        ))}
      </span>
      <span className="ml-1 text-ink-muted">with {crew.data.map((c) => c.first_name).join(' · ')}</span>
    </span>
  )
}

export function OtherJobs({ jobs, empty, me, openEntry, activeJobId, compact = false, className }: {
  jobs: MyJobCard[]; empty: string; me: string | undefined; openEntry: TimeEntry | null | undefined; activeJobId?: string; compact?: boolean; className?: string
}) {
  return (
    <Section title="Your other jobs" className={className}>
      {jobs.length === 0 ? (
        <p className="text-ink-muted">{empty}</p>
      ) : (
        <ul className="flex flex-col gap-2.5">
          {jobs.map((job) => (
            <li key={job.id}>
              <TechCard className={`flex flex-col gap-2.5 ${activeJobId === job.id ? 'border-navy ring-1 ring-navy/30' : ''}`}>
                <Link href={`/my/jobs/${job.id}`} className="flex min-h-11 flex-col gap-0.5 rounded-md hover:bg-muted/50">
                  <span className="font-mono text-ink-muted">{jobLabel(job.job_number, job.phase_no)}</span>
                  <span className="text-lg font-semibold break-words">{job.title}</span>
                  <span className="break-words text-ink2">{job.customer_name}</span>
                  {job.site_address ? <span className="break-words text-ink-muted">{job.site_address}</span> : null}
                  <span className="text-ink-muted">
                    {job.tasks.length === 0
                      ? 'All your tasks are done'
                      : `${job.tasks.length} open ${job.tasks.length === 1 ? 'task' : 'tasks'}`}
                  </span>
                </Link>
                {!compact && me && openEntry === null ? <CheckInButton jobId={job.id} userId={me} /> : null}
              </TechCard>
            </li>
          ))}
        </ul>
      )}
    </Section>
  )
}

export const otherJobsEmpty = (scheduled: boolean) => (scheduled ? 'All your jobs are on your schedule above.' : 'No jobs are assigned to you yet.')

export function NothingToday({ className }: { className?: string }) {
  return (
    <TechCard className={className}>
      <p className="text-ink-muted">Nothing scheduled today.</p>
    </TechCard>
  )
}

// The job page's left column (from 1024 px): the same sections, compact (no Check in or Directions).
export function TodayLists({ nowCard, later, tomorrow, otherJobs, me, openEntry, now, activeJobId }: {
  nowCard: TodayCard | null
  later: TodayCard[]
  tomorrow: TodayCard[]
  otherJobs: MyJobCard[]
  me: string | undefined
  openEntry: TimeEntry | null | undefined
  now: Date
  activeJobId?: string
}) {
  const hasToday = Boolean(nowCard || later.length > 0)
  return (
    <div className="flex flex-col gap-5 text-base">
      {nowCard ? <NowCard card={nowCard} me={me} openEntry={openEntry} now={now} compact /> : null}
      {!hasToday ? <NothingToday /> : null}
      <VisitList title="Later today" cards={later} activeJobId={activeJobId} />
      <VisitList title="Tomorrow" cards={tomorrow} activeJobId={activeJobId} />
      <OtherJobs jobs={otherJobs} empty={otherJobsEmpty(hasToday || tomorrow.length > 0)} me={me} openEntry={openEntry} activeJobId={activeJobId} compact />
    </div>
  )
}

// Today's stops in visit order, each with its own Directions (a plain list; no map on the phone).
export function TodayRoute({ stops, className }: { stops: TodayCard[]; className?: string }) {
  if (stops.length < 2) return null
  return (
    <Section title="Today's route" className={className}>
      <ol aria-label="Today's route" className={GROUPED}>
        {stops.map((c, i) => (
          <li key={c.jobId} className="flex flex-col pb-3">
            <VisitLink card={c} stop={i + 1} />
            {c.address ? <div className="px-4"><DirectionsButton address={c.address} className="w-full rounded-xl" /></div> : null}
          </li>
        ))}
      </ol>
    </Section>
  )
}
