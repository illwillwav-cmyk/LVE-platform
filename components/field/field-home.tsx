'use client'

// The field app's home ("Start your day"), for supervisors and office in field mode. Crew-safe: no money imports, 16px+ text, 44px+ controls.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, ChevronRight } from 'lucide-react'
import Link from 'next/link'
import { useState } from 'react'
import { LoadError } from '@/components/load-error'
import { NewServiceCallButton } from '@/components/service/service-call-dialog'
import { meQuery as meIdQuery } from '@/components/tech/check-in-card'
import { OnSiteBanner } from '@/components/tech/on-site-banner'
import { useViewAs } from '@/components/view-as/context'
import { MyActionItems } from '@/components/action-items/my-action-items'
import { MyWalks } from '@/components/walk/my-walks'
import { LargeTitle, todayEyebrow } from '@/components/tech/ui/large-title'
import { WeatherStrip } from '@/components/field/weather-strip'
import { Button } from '@/components/ui/button'
import { fetchFieldHome, fieldHomeKey, sortFieldJobs, startYourDay, supervisorBadgesKey, type FieldHome as Home } from '@/lib/field'
import { jobLabel } from '@/lib/job-common'
import { optimisticMutationOptions, useOptimisticData } from '@/lib/optimistic'
import { createClient } from '@/lib/supabase/client'
import { saveTaskEdit } from '@/lib/tasks'

const SHOWN = 5

const ago = (at: string) => {
  const minutes = Math.max(0, Math.round((Date.now() - new Date(at).getTime()) / 60_000))
  return minutes < 60 ? `${minutes} min ago` : minutes < 48 * 60 ? `${Math.round(minutes / 60)} h ago` : `${Math.round(minutes / 1440)} days ago`
}

function greeting(): string {
  const hour = Number(
    new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Phoenix',
      hour: 'numeric',
      hour12: false,
    }).format(new Date()),
  )
  if (hour < 12) return 'Good morning'
  if (hour < 17) return 'Good afternoon'
  return 'Good evening'
}

type Close = { id: string; title: string }
const applyClose = (h: Home, e: Close): Home => ({ ...h, review: h.review.filter((t) => t.id !== e.id) })

export function FieldHome() {
  const queryClient = useQueryClient()
  const mutationKey = ['field-home', 'done']
  const load = useQuery({ queryKey: fieldHomeKey, queryFn: () => fetchFieldHome(createClient()), refetchInterval: 30_000 })
  const meQuery = useQuery({
    queryKey: ['field', 'home', 'me'],
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const db = createClient()
      const uid = (await db.auth.getClaims()).data?.claims.sub
      if (!uid) return ''
      const { data } = await db.from('profiles').select('full_name').eq('id', uid).maybeSingle()
      return data?.full_name?.trim().split(/\s+/)[0] ?? ''
    },
  })
  // My job walks: mine, or the supervisor's I am viewing as.
  const viewAs = useViewAs()
  const { data: signedIn } = useQuery(meIdQuery)
  const who = viewAs?.id ?? signedIn
  const home = useOptimisticData<Home, Close>(fieldHomeKey, mutationKey, applyClose)
  const options = optimisticMutationOptions<Home, Close>({
    queryClient,
    queryKey: fieldHomeKey,
    mutationKey,
    apply: applyClose,
    mutationFn: (e) => saveTaskEdit(createClient(), [], { type: 'task.update', id: e.id, patch: { status: 'done' } }),
    errorMessage: (e) => `Couldn’t close “${e.title}”. It is back on the list.`,
  })
  const [failed, setFailed] = useState<{ task: Close; message: string } | null>(null)
  const close = useMutation({
    ...options,
    onMutate: () => setFailed(null),
    onSuccess: (...args) => {
      options.onSuccess?.(...args)
      void queryClient.invalidateQueries({ queryKey: fieldHomeKey })
      void queryClient.invalidateQueries({ queryKey: ['tasks'] })
      void queryClient.invalidateQueries({ queryKey: supervisorBadgesKey })
    },
    onError: (error, task, ...rest) => {
      options.onError?.(error, task, ...rest)
      setFailed({ task, message: error.message })
    },
  })

  if (!home) {
    return load.isError ? <LoadError phone what="the field home" onRetry={() => load.refetch()} /> : <p className="text-base text-ink-muted">Loading…</p>
  }

  const counts = startYourDay(home, home.crew)
  const needsCount = counts.problems + counts.review
  const sortedJobs = sortFieldJobs(home.jobs)
  const firstName = meQuery.data

  const steps = [
    {
      num: 1,
      count: counts.problems,
      activeLabel: `Clear problems (${counts.problems})`,
      zeroLabel: 'No problems to clear',
      href: '/field/roadblocks',
    },
    {
      num: 2,
      count: counts.review,
      activeLabel: `Review finished work (${counts.review})`,
      zeroLabel: 'Nothing to review',
      href: '#review',
    },
    {
      num: 3,
      count: counts.unassigned,
      activeLabel: `Assign tasks with no one on them (${counts.unassigned})`,
      zeroLabel: 'Every task has someone',
      href: '/field/tasks?assignee=none&status=todo,scheduled,in_progress,blocked,review',   // not Done: the count leaves those out
    },
    {
      num: 4,
      count: counts.onSite,
      activeLabel: `See who’s on site (${counts.onSite})`,
      zeroLabel: 'No one on site yet',
      href: '#crew',
    },
  ]

  return (
    <div className="flex flex-col gap-6 text-base">
      <div className="flex flex-col gap-1">
        <LargeTitle eyebrow={todayEyebrow()} title={`${greeting()}${firstName ? `, ${firstName}.` : '.'}`} />
        <p className="text-base text-ink2">
          {needsCount === 0
            ? 'All clear right now.'
            : `${needsCount} ${needsCount === 1 ? 'thing needs' : 'things need'} you.`}
        </p>
      </div>

      <WeatherStrip />

      <NewServiceCallButton area="field" className="h-11 self-start px-4 text-base" />

      {/* A supervisor checked in on a task they have since come off still checks out here. */}
      <OnSiteBanner jobHref={(id) => `/field/jobs/${id}`} />

      <section aria-labelledby="start-day-heading" className="flex flex-col gap-2">
        <h2 id="start-day-heading" className="text-base font-semibold uppercase tracking-wide text-ink-muted">
          Start your day
        </h2>
        <ol className="flex flex-col gap-2">
          {steps.map((s) => {
            const done = s.count === 0
            const content = (
              <>
                <span
                  aria-hidden
                  className={`flex size-7 shrink-0 items-center justify-center rounded-full text-base font-semibold ${
                    done ? 'bg-muted text-ink-muted' : 'bg-primary/10 text-primary'
                  }`}
                >
                  {done ? <Check className="size-4" /> : s.num}
                </span>
                <span className={`min-w-0 flex-1 break-words ${done ? 'text-ink-muted' : 'font-medium text-foreground'}`}>
                  {done ? s.zeroLabel : s.activeLabel}
                </span>
                <ChevronRight className="size-5 shrink-0 text-ink-muted" aria-hidden />
              </>
            )
            return (
              <li key={s.num}>
                {s.href.startsWith('#') ? (
                  <a
                    href={s.href}
                    className="flex min-h-12 items-center gap-3 rounded-lg border px-3 py-2.5 hover:bg-muted"
                  >
                    {content}
                  </a>
                ) : (
                  <Link
                    href={s.href}
                    className="flex min-h-12 items-center gap-3 rounded-lg border px-3 py-2.5 hover:bg-muted"
                  >
                    {content}
                  </Link>
                )}
              </li>
            )
          })}
        </ol>
      </section>

      <MyActionItems userId={who} withTeam reportBase="/field/meetings" readOnly={!!viewAs} />
      <MyWalks userId={who} basePath="/field/walks" />

      {home.roadblocks.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="text-lg font-semibold">Needs a look</h2>
          <ul className="flex flex-col gap-2">
            {home.roadblocks.slice(0, SHOWN).map((r) => (
              <li key={r.id}>
                <Link href={`/field/jobs/${r.jobId}`} className="flex min-h-11 flex-col gap-1 rounded-lg border p-3 hover:bg-muted">
                  <span className="font-mono text-ink-muted">{jobLabel(r.jobNumber, r.jobPhase)}{r.taskTitle && ` · ${r.taskTitle}`}</span>
                  <span className="font-medium break-words whitespace-pre-wrap">{r.reason}</span>
                  <span className="text-ink-muted">{r.who} · {ago(r.createdAt)}</span>
                </Link>
              </li>
            ))}
          </ul>
          {home.roadblocks.length > SHOWN && (
            <Link href="/field/roadblocks" className="flex h-11 items-center self-start underline">Show all {home.roadblocks.length}</Link>
          )}
        </section>
      )}

      <section id="review" className="flex flex-col gap-2">
        <h2 className="text-lg font-semibold">Ready for review</h2>
        {failed && (
          <p role="alert" className="flex flex-wrap items-center gap-2 text-destructive">
            <span className="min-w-0 break-words">Couldn’t close “{failed.task.title}”: {failed.message}</span>
            <Button variant="outline" className="h-11 px-4 text-base" onClick={() => close.mutate(failed.task)}>Retry</Button>
          </p>
        )}
        {home.review.length === 0 ? <p className="text-ink-muted">Nothing is waiting to be closed.</p> : (
          <ul className="flex flex-col gap-2">
            {home.review.slice(0, SHOWN).map((t) => (
              <li key={t.id} className="flex items-center gap-3 rounded-lg border p-3">
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="font-medium break-words">{t.title}</span>
                  <Link href={`/field/jobs/${t.jobId}`} className="flex min-h-11 items-center self-start font-mono text-ink-muted underline">{jobLabel(t.jobNumber, t.jobPhase)}</Link>
                </div>
                <Button className="h-11 px-5 text-base" onClick={() => close.mutate({ id: t.id, title: t.title })}>Done</Button>
              </li>
            ))}
          </ul>
        )}
        {home.review.length > SHOWN && (
          <Link href="/field/tasks?status=review" className="flex h-11 items-center self-start underline">Show all {home.review.length}</Link>
        )}
      </section>

      <section id="crew" className="flex flex-col gap-2">
        <h2 className="text-lg font-semibold">Crew today</h2>
        {home.crew.length === 0 ? (
          <p className="text-ink-muted">No crew members listed yet.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {home.crew.map((c) => (
              <li key={c.userId} className="flex flex-wrap items-baseline justify-between gap-2 rounded-lg border p-3">
                <span className="font-medium break-words">{c.name}</span>
                {c.onSiteAt ? (
                  <span className="text-ink-muted break-words">
                    {c.onSiteAt} · on site since {c.since}
                  </span>
                ) : (
                  <span className="text-ink-muted">
                    not checked in · {c.openTasks === 1 ? '1 open task' : `${c.openTasks} open tasks`}
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="text-lg font-semibold">Jobs</h2>
        {sortedJobs.length === 0 ? (
          <p className="text-ink-muted">No active jobs. Jobs appear here when the office accepts a bid.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {sortedJobs.map((j) => (
              <li key={j.id}>
                <Link href={`/field/jobs/${j.id}`} className="flex min-h-11 flex-col gap-1 rounded-lg border p-3 hover:bg-muted">
                  <span className="font-medium break-words">
                    {j.title} · <span className="font-mono text-ink-muted">{jobLabel(j.job_number, j.phase_no)}</span>
                  </span>
                  <span className="break-words text-ink-muted">{j.customer_name}</span>
                  <span className="text-ink-muted">
                    {j.openRoadblocks > 0 && `${j.openRoadblocks === 1 ? '1 problem' : `${j.openRoadblocks} problems`} · `}
                    {j.review > 0 && `${j.review} to review · `}
                    {j.unassigned > 0 && `${j.unassigned} unassigned · `}
                    {j.openTasks === 1 ? '1 open task' : `${j.openTasks} open tasks`}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
