'use client'

import { MapPin, Phone } from 'lucide-react'
import Link from 'next/link'
import { DirectionsButton } from '@/components/tech/before-you-go'
import { CheckInButton } from '@/components/tech/check-in-card'
import { TechCard } from '@/components/tech/ui/card'
import { Button } from '@/components/ui/button'
import { jobLabel } from '@/lib/job-common'
import { formatShortTime } from '@/lib/schedule'
import type { MyJobCard } from '@/lib/tech'
import { elapsedLabel, type TimeEntry } from '@/lib/time'
import type { TodayCard } from '@/lib/today'

function VisitRow({ card, activeJobId }: { card: TodayCard; activeJobId?: string }) {
  const selected = activeJobId === card.jobId
  return (
    <li>
      <TechCard className={selected ? 'border-primary ring-1 ring-primary/30' : undefined}>
        <Link
          href={`/my/jobs/${card.jobId}`}
          className="flex min-h-11 flex-col gap-1 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <div className="flex items-baseline justify-between gap-2">
            <span className="font-semibold text-primary">
              {card.allDay ? 'All day' : card.startsAt ? formatShortTime(card.startsAt) : 'Today'}
            </span>
            <span className="font-mono text-muted-foreground">{card.jobLabel}</span>
          </div>
          <span className="font-semibold break-words">{card.title}</span>
          {card.address ? <span className="break-words text-muted-foreground">{card.address}</span> : null}
        </Link>
      </TechCard>
    </li>
  )
}

export function TodayLists({
  nowCard,
  later,
  tomorrow,
  otherJobs,
  me,
  openEntry,
  now,
  activeJobId,
  compact = false,
  route = [],
}: {
  nowCard: TodayCard | null
  later: TodayCard[]
  tomorrow: TodayCard[]
  otherJobs: MyJobCard[]
  me: string | undefined
  openEntry: TimeEntry | null | undefined
  now: Date
  activeJobId?: string
  compact?: boolean
  route?: TodayCard[]
}) {
  const hasToday = Boolean(nowCard || later.length > 0)

  return (
    <div className="flex flex-col gap-5 text-base">
      {nowCard ? (
        <section className="flex flex-col gap-2">
          <h2 className="text-lg font-semibold">{nowCard.current ? 'On site now' : 'Now'}</h2>
          <TechCard className="flex flex-col gap-3 border-primary/50">
            <div className="flex items-baseline justify-between gap-2">
              <span className="font-semibold text-primary">
                {nowCard.current && openEntry
                  ? `On site ${elapsedLabel(openEntry.started_at, now)}`
                  : nowCard.allDay
                    ? 'All day'
                    : nowCard.startsAt
                      ? formatShortTime(nowCard.startsAt)
                      : 'Today'}
              </span>
              <span className="font-mono text-muted-foreground">{nowCard.jobLabel}</span>
            </div>

            <Link href={`/my/jobs/${nowCard.jobId}`} className="flex min-h-11 flex-col gap-1 rounded-md hover:bg-muted/50">
              <span className="text-lg font-semibold break-words">{nowCard.title}</span>
              {nowCard.address ? (
                <span className="flex items-start gap-1.5 break-words text-muted-foreground">
                  <MapPin className="mt-1 size-4 shrink-0" aria-hidden />
                  <span>{nowCard.address}</span>
                </span>
              ) : null}
              {nowCard.contact && !nowCard.phone ? (
                <span className="break-words text-muted-foreground">{nowCard.contact}</span>
              ) : null}
            </Link>

            {!compact && (nowCard.address || nowCard.phone) ? (
              <div className="flex flex-wrap gap-2">
                {nowCard.address ? <DirectionsButton address={nowCard.address} className="flex-1" /> : null}
                {nowCard.phone ? (
                  <Button
                    variant="outline"
                    className="h-11 flex-1 gap-1.5 text-base"
                    render={<a href={`tel:${nowCard.phone}`} />}
                  >
                    <Phone className="size-4" aria-hidden />
                    Call
                  </Button>
                ) : null}
              </div>
            ) : null}

            {!compact ? (
              nowCard.current ? (
                <Button className="h-12 w-full text-base" render={<Link href={`/my/jobs/${nowCard.jobId}`} />}>
                  Open job
                </Button>
              ) : me && openEntry === null ? (
                <div className="flex flex-col gap-2">
                  <CheckInButton jobId={nowCard.jobId} userId={me} />
                  <Button variant="outline" className="h-11 w-full text-base" render={<Link href={`/my/jobs/${nowCard.jobId}`} />}>
                    Open job
                  </Button>
                </div>
              ) : (
                <Button className="h-12 w-full text-base" render={<Link href={`/my/jobs/${nowCard.jobId}`} />}>
                  Open job
                </Button>
              )
            ) : null}
          </TechCard>
        </section>
      ) : null}

      {!hasToday ? (
        <TechCard>
          <p className="text-muted-foreground">Nothing scheduled today.</p>
        </TechCard>
      ) : null}

      {later.length > 0 ? (
        <section className="flex flex-col gap-2">
          <h2 className="text-lg font-semibold">Later today</h2>
          <ul className="flex flex-col gap-2.5">
            {later.map((c) => (
              <VisitRow key={c.jobId} card={c} activeJobId={activeJobId} />
            ))}
          </ul>
        </section>
      ) : null}

      <TodayRoute stops={route} />

      {tomorrow.length > 0 ? (
        <section className="flex flex-col gap-2">
          <h2 className="text-lg font-semibold">Tomorrow</h2>
          <ul className="flex flex-col gap-2.5">
            {tomorrow.map((c) => (
              <VisitRow key={c.jobId} card={c} activeJobId={activeJobId} />
            ))}
          </ul>
        </section>
      ) : null}

      <section className="flex flex-col gap-2">
        <h2 className="text-lg font-semibold">Your other jobs</h2>
        {otherJobs.length === 0 ? (
          <p className="text-muted-foreground">
            {hasToday || tomorrow.length > 0 ? 'All your jobs are on your schedule above.' : 'No jobs are assigned to you yet.'}
          </p>
        ) : (
          <ul className="flex flex-col gap-2.5">
            {otherJobs.map((job) => {
              const selected = activeJobId === job.id
              return (
                <li key={job.id}>
                  <TechCard className={`flex flex-col gap-2.5 ${selected ? 'border-primary ring-1 ring-primary/30' : ''}`}>
                    <Link href={`/my/jobs/${job.id}`} className="flex min-h-11 flex-col gap-1 rounded-md hover:bg-muted/50">
                      <span className="font-mono text-muted-foreground">{jobLabel(job.job_number, job.phase_no)}</span>
                      <span className="font-semibold break-words">{job.title}</span>
                      <span className="break-words text-muted-foreground">{job.customer_name}</span>
                      {job.site_address ? <span className="break-words text-muted-foreground">{job.site_address}</span> : null}
                      <span className="text-muted-foreground">
                        {job.tasks.length === 0
                          ? 'All your tasks are done'
                          : `${job.tasks.length} open ${job.tasks.length === 1 ? 'task' : 'tasks'}`}
                      </span>
                    </Link>
                    {!compact && me && openEntry === null ? <CheckInButton jobId={job.id} userId={me} /> : null}
                  </TechCard>
                </li>
              )
            })}
          </ul>
        )}
      </section>
    </div>
  )
}

// Today's stops in visit order, each with its own Directions (a plain list; no map on the phone).
export function TodayRoute({ stops }: { stops: TodayCard[] }) {
  if (stops.length < 2) return null
  return (
    <section className="flex flex-col gap-2 text-base">
      <h2 className="text-lg font-semibold">Today&apos;s route</h2>
      <ol aria-label="Today's route" className="flex flex-col gap-2.5">
        {stops.map((c, i) => (
          <li key={c.jobId}>
            <TechCard className="flex flex-col gap-2">
              <Link href={`/my/jobs/${c.jobId}`} className="flex min-h-11 flex-col gap-0.5 rounded-md hover:bg-muted/50">
                <span className="font-semibold text-primary">
                  {i + 1}. {c.allDay ? 'All day' : c.startsAt ? formatShortTime(c.startsAt) : 'Today'}
                  <span className="ml-2 font-mono font-normal text-muted-foreground">{c.jobLabel}</span>
                </span>
                <span className="font-semibold break-words">{c.title}</span>
                {c.address ? <span className="break-words text-muted-foreground">{c.address}</span> : null}
              </Link>
              {c.address ? <DirectionsButton address={c.address} className="w-full" /> : null}
            </TechCard>
          </li>
        ))}
      </ol>
    </section>
  )
}
