'use client'

import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Settings } from 'lucide-react'
import Link from 'next/link'
import { useEffect, useMemo, useState } from 'react'
import { WeatherStrip } from '@/components/field/weather-strip'
import { LoadError } from '@/components/load-error'
import { MobilePermissionsCard } from '@/components/mobile/pwa-setup'
import { meQuery, useMyOpenEntry, useNow } from '@/components/tech/check-in-card'
import { DueToday } from '@/components/tech/due-today'
import { MyRequestList } from '@/components/tech/my-request-list'
import { OnSiteBanner } from '@/components/tech/on-site-banner'
import { QuickClockInCard } from '@/components/tech/quick-clock-in-card'
import { useInstructionGate } from '@/components/tech/special-instruction'
import { NothingToday, NowCard, OtherJobs, otherJobsEmpty, Section, TodayRoute, VisitList } from '@/components/tech/today-list'
import { useMyName } from '@/components/tech/ui/app-shell'
import { LargeTitle, todayEyebrow } from '@/components/tech/ui/large-title'
import { useViewAs } from '@/components/view-as/context'
import { MyActionItems } from '@/components/action-items/my-action-items'
import { MyWalks } from '@/components/walk/my-walks'
import { PHOENIX } from '@/lib/az-clock'
import { fieldLogQuery } from '@/lib/field-log'
import { fetchMyAllRequests, homeRequests, myAllRequestsKey } from '@/lib/material-requests'
import { fetchJobPurchaseOrders, jobPosKey } from '@/lib/purchasing'
import { fetchJobRoadblocks, fetchMyProblems, homeProblems, jobRoadblocksKey, myRoadblocksKey } from '@/lib/roadblocks'
import { fetchMySchedules, mySchedulesKey } from '@/lib/schedule'
import { createClient } from '@/lib/supabase/client'
import { fetchMyJob, fetchMyJobs, localToday, myJobKey, myJobsKey, myTaskList } from '@/lib/tech'
import { greeting, todayCards } from '@/lib/today'

// Tech Today screen (/my), the Studio "My day": greeting, weather, the visit card, Due today, the latest note, later
// visits, the route, tomorrow, other jobs, my problems and phone setup. One column on phones and tablets; from 1024 px
// (Surface landscape) two: the day on the left, the rest on the right. On phones the two columns' sections interleave
// in one column through `order` (the column wrappers are `contents` there).
export default function TechHomePage() {
  const now = useNow()
  const [today] = useState(localToday)
  const queryClient = useQueryClient()
  // Viewing as a tech (office, read only): the tech's jobs and visits; nothing that acts as "me" (check-in, clock-in,
  // requests) is shown or loaded.
  const viewAs = useViewAs()
  const { data: signedIn } = useQuery(meQuery)
  const me = viewAs ? undefined : signedIn
  const who = viewAs?.id ?? me
  const name = useMyName()
  const open = useMyOpenEntry(me || undefined)
  const jobs = useQuery({ queryKey: myJobsKey, queryFn: () => fetchMyJobs(createClient(), viewAs?.id), staleTime: 30_000 })
  const mySchedule = useQuery({
    queryKey: mySchedulesKey,
    queryFn: () => fetchMySchedules(createClient(), who!),
    enabled: !!who,
    staleTime: 60_000,
  })
  // Re-read every 15 s as well, so the office's answer shows up.
  const requests = useQuery({
    queryKey: myAllRequestsKey,
    queryFn: () => fetchMyAllRequests(createClient(), me!),
    enabled: !!me,
    refetchInterval: 15_000,
  })
  const problems = useQuery({
    queryKey: myRoadblocksKey,
    queryFn: () => fetchMyProblems(createClient(), me!),
    enabled: !!me,
    refetchInterval: 15_000,
  })

  // Pre-cache each assigned job's full detail & pickup status in the background while online
  // so techs can open any assigned job in a dead zone (persisted to localStorage via lib/offline-cache).
  useEffect(() => {
    if (!jobs.data?.length) return
    if (typeof navigator !== 'undefined' && !navigator.onLine) return
    const db = createClient()
    for (const job of jobs.data.slice(0, 8)) {
      void queryClient.prefetchQuery({
        queryKey: myJobKey(job.id),
        queryFn: () => fetchMyJob(db, job.id, viewAs?.id),
        staleTime: 5 * 60_000,
      })
      void queryClient.prefetchQuery(fieldLogQuery(job.id))
      void queryClient.prefetchQuery({
        queryKey: jobRoadblocksKey(job.id),
        queryFn: () => fetchJobRoadblocks(db, job.id),
        staleTime: 15_000,
      })
      void queryClient.prefetchQuery({
        queryKey: jobPosKey(job.id),
        queryFn: () => fetchJobPurchaseOrders(db, job.id),
        staleTime: 5 * 60_000,
      })
    }
  }, [jobs.data, queryClient, viewAs?.id])

  // Ticking a task To do as Finished starts it: its special instruction pops first, once a day (never in View as).
  const myRows = useMemo(() => (jobs.data ? myTaskList(jobs.data, today) : []), [jobs.data, today])
  const gateTasks = useMemo(() => myRows.map((r) => ({ id: r.id, job_id: r.jobId, title: r.title, status: r.status, special_instruction: r.special_instruction ?? '' })), [myRows])
  const instructions = useInstructionGate({ tasks: gateTasks, me, enabled: !!jobs.data, pop: false })
  const gate = (taskId: string, then: () => void) => {
    const t = gateTasks.find((x) => x.id === taskId)
    return t ? instructions.gate(t, then) : then()
  }

  const grouped = jobs.data
    ? todayCards(mySchedule.data ?? [], jobs.data, open.data?.job_id ?? null, now)
    : null
  const nowJob = grouped?.now ?? null
  const title = viewAs ? `${viewAs.name}’s day` : name ? `${greeting(now)}, ${name.split(/\s+/)[0]}` : greeting(now)
  const hasToday = Boolean(grouped && (grouped.now || grouped.later.length > 0))

  return (
    <>
    {instructions.modal}
    <div className="mx-auto flex max-w-xl flex-col gap-5 text-base lg:grid lg:max-w-[1440px] lg:grid-cols-[minmax(0,1fr)_400px] lg:items-start lg:gap-6">
      <div className="contents lg:flex lg:flex-col lg:gap-5">
        <LargeTitle eyebrow={todayEyebrow()} title={title} className="order-1" />
        <div className="order-2"><WeatherStrip /></div>
        {viewAs ? null : <div className="order-3 empty:hidden"><OnSiteBanner nowJobId={nowJob?.current ? nowJob.jobId : undefined} /></div>}

        {grouped && jobs.isError ? <div className="order-3"><LoadError phone saved what="your jobs" onRetry={() => jobs.refetch()} /></div> : null}
        {!grouped ? (
          <div className="order-4">
            {jobs.isError ? <LoadError phone what="your jobs" onRetry={() => jobs.refetch()} /> : <p className="text-ink-muted">Loading…</p>}
          </div>
        ) : (
          <>
            {nowJob ? <NowCard card={nowJob} me={me} openEntry={open.data} now={now} className="order-4" /> : <NothingToday className="order-4" />}
            {/* View as: the ticks render, disabled. */}
            <fieldset disabled={!!viewAs} className="order-5 min-w-0 empty:hidden">
              <DueToday rows={myRows} gate={gate} />
            </fieldset>
            <MyActionItems userId={who} withTeam={false} reportBase={null} readOnly={!!viewAs} className="order-6" />
            <MyWalks userId={who} basePath="/my/walks" className="order-7" />
            <VisitList title="Later today" cards={grouped.later} className="order-7" />
            <TodayRoute stops={grouped.route} className="order-8" />
          </>
        )}
      </div>

      <div className="contents lg:flex lg:flex-col lg:gap-5">
        {nowJob ? <LatestNote jobId={nowJob.jobId} me={who} className="order-6" /> : null}
        {grouped ? (
          <>
            <VisitList title="Tomorrow" cards={grouped.tomorrow} className="order-9" />
            <OtherJobs jobs={grouped.otherJobs} empty={otherJobsEmpty(hasToday || grouped.tomorrow.length > 0)} me={me} openEntry={open.data} className="order-10" />
          </>
        ) : null}

        {viewAs ? null : <Section title="My problems" className="order-11">
          {!requests.data || !problems.data ? (
            requests.isError || problems.isError ? (
              <LoadError
                phone
                what="your problems"
                onRetry={() => {
                  void requests.refetch()
                  void problems.refetch()
                }}
              />
            ) : (
              <p className="text-ink-muted">Loading…</p>
            )
          ) : (
            <MyRequestList rows={homeRequests(requests.data, now)} problems={homeProblems(problems.data, now)} />
          )}
        </Section>}

        {/* Set up once, so at the bottom: permissions and alerts, and clock in by job number. Never in View as. */}
        {me ? (
          <details className="order-12 rounded-[14px] border border-line bg-surface shadow-card">
            <summary className="flex min-h-[52px] cursor-pointer list-none items-center gap-3 px-4 font-semibold">
              <Settings className="size-5 text-navy" aria-hidden />
              Phone setup
            </summary>
            <div className="flex flex-col gap-4 px-4 pb-4">
              <MobilePermissionsCard compact />
              {open.data !== undefined ? <QuickClockInCard userId={me} openEntry={open.data} /> : null}
            </div>
          </details>
        ) : null}
      </div>
    </div>
    </>
  )
}

// The newest note on the visit's job by someone else in the last 48 h (notes carry no author role, so not "From the
// office"). Reply opens the job's Info, where the note form is. Read from the persisted field log.
function LatestNote({ jobId, me, className }: { jobId: string; me: string | undefined; className?: string }) {
  const log = useQuery(fieldLogQuery(jobId))
  const now = useNow()
  const note = log.data?.notes.find((n) => n.author_id !== me && now.getTime() - new Date(n.created_at).getTime() < 48 * 3_600_000)
  if (!note) return null
  return (
    <Section title="Latest note" className={className}>
      <div className="flex flex-col gap-1 rounded-[14px] rounded-tl-sm border border-line bg-surface px-4 py-3 shadow-card">
        <p className="text-ink-muted">
          {note.author_name} · {new Date(note.created_at).toLocaleString([], { timeZone: PHOENIX, weekday: 'short', hour: 'numeric', minute: '2-digit' })}
        </p>
        <p className="break-words whitespace-pre-wrap">{note.body}</p>
      </div>
      <Link href={`/my/jobs/${jobId}?view=info`} className="flex min-h-11 w-fit items-center px-1 font-semibold text-navy">Reply</Link>
    </Section>
  )
}
