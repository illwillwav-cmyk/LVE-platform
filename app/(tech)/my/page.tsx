'use client'

import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ClipboardCheck } from 'lucide-react'
import { useEffect } from 'react'
import { LoadError } from '@/components/load-error'
import { MobilePermissionsCard } from '@/components/mobile/pwa-setup'
import { meQuery, useMyOpenEntry, useNow } from '@/components/tech/check-in-card'
import { MyRequestList } from '@/components/tech/my-request-list'
import { OnSiteBanner } from '@/components/tech/on-site-banner'
import { QuickClockInCard } from '@/components/tech/quick-clock-in-card'
import { TodayLists } from '@/components/tech/today-list'
import { TechCard } from '@/components/tech/ui/card'
import { fieldLogQuery } from '@/lib/field-log'
import { fetchMyAllRequests, homeRequests, myAllRequestsKey } from '@/lib/material-requests'
import { fetchJobPurchaseOrders, jobPosKey } from '@/lib/purchasing'
import { fetchJobRoadblocks, fetchMyProblems, homeProblems, jobRoadblocksKey, myRoadblocksKey } from '@/lib/roadblocks'
import { fetchMySchedules, mySchedulesKey } from '@/lib/schedule'
import { createClient } from '@/lib/supabase/client'
import { fetchMyJob, fetchMyJobs, myJobKey, myJobsKey } from '@/lib/tech'
import { todayCards } from '@/lib/today'

// Tech Today screen (/my): visits as cards, active check-in at top, other jobs and problems below.
// On desktop (>= 1024 px), shows this list in the left column and "Pick a job" in the main area.
export default function TechHomePage() {
  const now = useNow()
  const queryClient = useQueryClient()
  const { data: me } = useQuery(meQuery)
  const open = useMyOpenEntry(me || undefined)
  const jobs = useQuery({ queryKey: myJobsKey, queryFn: () => fetchMyJobs(createClient()), staleTime: 30_000 })
  const mySchedule = useQuery({
    queryKey: mySchedulesKey,
    queryFn: () => fetchMySchedules(createClient(), me!),
    enabled: !!me,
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
        queryFn: () => fetchMyJob(db, job.id),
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
  }, [jobs.data, queryClient])

  const grouped = jobs.data
    ? todayCards(mySchedule.data ?? [], jobs.data, open.data?.job_id ?? null, now)
    : null

  return (
    <div className="mx-auto max-w-xl lg:max-w-none lg:grid lg:grid-cols-[360px_minmax(0,1fr)] lg:items-start lg:gap-6">
      <div className="flex flex-col gap-4 text-base">
        <h1 className="text-xl font-semibold">Today</h1>
        <OnSiteBanner />
        <MobilePermissionsCard compact />
        {me && open.data !== undefined ? <QuickClockInCard userId={me} openEntry={open.data} /> : null}

        {grouped && jobs.isError ? <LoadError phone saved what="your jobs" onRetry={() => jobs.refetch()} /> : null}
        {!grouped ? (
          jobs.isError ? (
            <LoadError phone what="your jobs" onRetry={() => jobs.refetch()} />
          ) : (
            <p className="text-muted-foreground">Loading…</p>
          )
        ) : (
          <TodayLists
            nowCard={grouped.now}
            later={grouped.later}
            tomorrow={grouped.tomorrow}
            otherJobs={grouped.otherJobs}
            me={me}
            openEntry={open.data}
            now={now}
            route={grouped.route}
          />
        )}

        <section className="flex flex-col gap-2">
          <h2 className="text-lg font-semibold">My problems</h2>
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
              <p className="text-muted-foreground">Loading…</p>
            )
          ) : (
            <MyRequestList rows={homeRequests(requests.data, now)} problems={homeProblems(problems.data, now)} />
          )}
        </section>
      </div>

      <div className="hidden lg:block">
        <TechCard className="flex min-h-[320px] flex-col items-center justify-center gap-2 text-center">
          <ClipboardCheck className="size-8 text-muted-foreground" aria-hidden />
          <p className="text-lg font-semibold">Pick a job</p>
          <p className="max-w-sm text-base text-muted-foreground">
            Open any job on the left to see its tasks, prints, site notes, and end-of-day check-out.
          </p>
        </TechCard>
      </div>
    </div>
  )
}
