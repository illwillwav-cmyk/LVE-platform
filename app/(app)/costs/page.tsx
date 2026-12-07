'use client'
// Office only (the office layout sends anyone else away): running jobs, profit and WIP.
// Each tab asks the database only for the jobs it shows.
import { useQuery } from '@tanstack/react-query'
import { useRouter } from 'next/navigation'
import { use, useMemo, useState } from 'react'
import { ProfitTable, type Window } from '@/components/costs/profit-table'
import { RunningJobs } from '@/components/costs/running-jobs'
import { WipTable } from '@/components/costs/wip-table'
import { LoadError } from '@/components/load-error'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { CARD, PageHead, StudioPage } from '@/components/ui/studio-page'
import {
  fetchJobBilled, fetchJobCosts, fetchLastCheckouts, fetchWipTasks, inLastDays, jobBilledKey, jobCostsKey, lastCheckoutKey, wipTasksKey,
} from '@/lib/job-costing'
import { jobsQuery } from '@/lib/jobs'
import { createClient } from '@/lib/supabase/client'

const TABS = [['running', 'Running jobs'], ['profit', 'Profit'], ['wip', 'WIP']] as const
const NONE: string[] = []

export default function CostsPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const asked = use(searchParams).tab
  const tab = TABS.some(([t]) => t === asked) ? asked! : 'running'
  const wip = tab === 'wip'
  const router = useRouter()
  const [days, setDays] = useState<Window>(90)
  const jobs = useQuery({ ...jobsQuery, refetchInterval: 30_000 })
  // "Now" moves on with every refetch, so the 30/90-day windows roll while the page is open.
  const now = useMemo(() => new Date(jobs.dataUpdatedAt), [jobs.dataUpdatedAt])
  const { activeIds, completedIds } = useMemo(() => ({
    activeIds: jobs.data?.filter((j) => j.status === 'active').map((j) => j.id) ?? NONE,
    completedIds: jobs.data?.filter((j) => j.status === 'complete').map((j) => j.id) ?? NONE,
  }), [jobs.data])
  // Finish dates are only needed for completed jobs: the Profit tab and the 90-day margin tile.
  const checkouts = useQuery({
    queryKey: lastCheckoutKey(completedIds), queryFn: () => fetchLastCheckouts(createClient(), completedIds),
    enabled: !wip && !!jobs.data, refetchInterval: 30_000,
  })
  const finished = checkouts.data
  const ids = useMemo(() => {
    if (wip) return activeIds
    if (!finished) return null
    const recent = (d: number | null) => completedIds.filter((id) => d === null || inLastDays(finished.get(id), d, now))
    return tab === 'profit' ? recent(days) : [...activeIds, ...recent(90)]
  }, [wip, tab, days, activeIds, completedIds, finished, now])
  const costs = useQuery({
    queryKey: jobCostsKey(ids ?? NONE), queryFn: () => fetchJobCosts(createClient(), ids!), enabled: !!jobs.data && !!ids,
    refetchInterval: 30_000,
  })
  const tasks = useQuery({ queryKey: wipTasksKey, queryFn: () => fetchWipTasks(createClient()), refetchInterval: 30_000, enabled: wip })
  const billed = useQuery({ queryKey: jobBilledKey('all'), queryFn: () => fetchJobBilled(createClient()), refetchInterval: 30_000, enabled: wip })
  const failed = jobs.isError || costs.isError || (!wip && checkouts.isError) || (wip && (tasks.isError || billed.isError))
  const retry = () => { jobs.refetch(); costs.refetch(); if (wip) { tasks.refetch(); billed.refetch() } else checkouts.refetch() }

  let body: React.ReactNode = <p className={`${CARD} text-sm text-ink-muted`}>Loading…</p>
  if (failed) body = <LoadError what="job costs" onRetry={retry} />
  else if (jobs.data && costs.data) {
    if (wip && tasks.data && billed.data) body = <WipTable jobs={jobs.data} costs={costs.data} tasks={tasks.data} billed={billed.data} />
    else if (tab === 'running' && finished) body = <RunningJobs jobs={jobs.data} costs={costs.data} finished={finished} now={now} />
    else if (tab === 'profit' && finished) {
      body = <ProfitTable jobs={jobs.data} costs={costs.data} finished={finished} now={now} days={days} onDays={setDays} />
    }
  }

  return (
    <StudioPage>
      <PageHead eyebrow="Running jobs, profit and WIP" title="Job costs" />
      <div className="overflow-x-auto">
        <Tabs value={tab} onValueChange={(v) => router.replace(`/costs?tab=${v}`, { scroll: false })}>
          <TabsList>{TABS.map(([v, label]) => <TabsTrigger key={v} value={v} className="px-2.5 data-active:bg-surface max-lg:min-h-11!">{label}</TabsTrigger>)}</TabsList>
        </Tabs>
      </div>
      {body}
    </StudioPage>
  )
}
