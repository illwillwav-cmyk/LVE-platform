'use client'

import { useQuery } from '@tanstack/react-query'
import { useId, useState } from 'react'
import { JobSetupCard } from '@/components/job/setup-card'
import { EstimateSummary } from '@/components/job/overview/estimate-summary'
import { JobDetails } from '@/components/job/overview/job-details'
import { JobHealthCard } from '@/components/job/overview/job-health'
import { JobScope } from '@/components/job/overview/job-scope'
import { LaborBurnCard } from '@/components/job/overview/labor-burn'
import { OpenItems } from '@/components/job/overview/open-items'
import { ProgressBySystem } from '@/components/job/overview/progress-by-system'
import { RecentActivity } from '@/components/job/overview/recent-activity'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { phoenixDay } from '@/lib/az-clock'
import type { JobHub } from '@/lib/hub'
import { fetchJobBilled, fetchJobCosts, jobBilledKey, jobCostsKey } from '@/lib/job-costing'
import { fetchJobOverview, hoursBySection, jobActivity, jobOverviewKey, jobPct, laborBurn, planSpan, sectionProgress, workDaysLeft } from '@/lib/job-overview'
import { jobLabel } from '@/lib/job-common'
import type { JobData, JobEdit } from '@/lib/jobs'
import { fetchJobRequests, jobRequestsKey } from '@/lib/material-requests'
import { fetchRfiList, rfiListKey } from '@/lib/rfi-queries'
import { fetchJobRoadblocks, jobRoadblocksKey } from '@/lib/roadblocks'
import { createClient } from '@/lib/supabase/client'

const NO_HUB: Pick<JobHub, 'tasks' | 'milestones' | 'visits'> = { tasks: [], milestones: [], visits: [] }

// `office` is loaded by the page: a query first created while this renders would update the page mid-render.
// Every read here shares its key with the tab that owns it (Costs, RFIs, Materials), so they share one cache.
export function OverviewTab({ data, office, edit, onGoTab, plan, planRetry, hub, unordered = 0, acceptedAt = null }: {
  data: JobData
  office: { id: string; full_name: string }[] | undefined // the office users a PM is picked from
  edit: (e: JobEdit) => void
  onGoTab: (q: Record<string, string>) => void
  plan: { hasVisit: boolean; hasCheckin: boolean; unordered: number } | null   // the flow bar's read; null while unknown
  planRetry?: () => void   // set when that read failed
  hub?: Pick<JobHub, 'tasks' | 'milestones' | 'visits'>
  unordered?: number   // material lines not on a PO
  acceptedAt?: string | null   // when the estimate was signed
}) {
  const { job, baseline } = data
  const id = job.id
  const [confirmCancel, setConfirmCancel] = useState(false)
  const uid = useId()
  const costs = useQuery({ queryKey: jobCostsKey(id), queryFn: () => fetchJobCosts(createClient(), [id]), refetchInterval: 30_000 })
  const billed = useQuery({ queryKey: jobBilledKey(id), queryFn: () => fetchJobBilled(createClient(), id), refetchInterval: 30_000 })
  const extra = useQuery({ queryKey: jobOverviewKey(id), queryFn: () => fetchJobOverview(createClient(), id), refetchInterval: 30_000 })
  const roadblocks = useQuery({ queryKey: jobRoadblocksKey(id), queryFn: () => fetchJobRoadblocks(createClient(), id), refetchInterval: 15_000 })
  const rfis = useQuery({ queryKey: rfiListKey(job.estimate_id, id), queryFn: () => fetchRfiList(createClient(), { estimateId: job.estimate_id, jobId: id }) })
  const requests = useQuery({ queryKey: jobRequestsKey(id), queryFn: () => fetchJobRequests(createClient(), id), refetchInterval: 15_000 })

  const now = new Date()
  const h = hub ?? NO_HUB
  const cost = costs.data?.get(id)
  const problems = (roadblocks.data ?? []).filter((r) => r.kind === 'problem' && r.status === 'open')
  const progress = sectionProgress(h.tasks, baseline, new Set(problems.map((p) => p.task_id).filter((t): t is string => !!t)))
  const pct = jobPct(h.tasks, baseline) ?? 0
  const span = planSpan(h)
  const today = phoenixDay(now)
  const bidHours = cost?.hasEstimate ? cost.bid.hours : null
  const burn = laborBurn({ entries: extra.data?.entries ?? [], bidHours: bidHours ?? 0, pct, plan: span, today: now })
  const activity = jobActivity({
    jobId: id, roadblocks: roadblocks.data ?? [], rfis: rfis.data ?? [], requests: requests.data ?? [],
    checkins: extra.data?.checkins ?? [], pos: extra.data?.pos ?? [], reports: extra.data?.reports ?? [], notes: extra.data?.notes ?? [],
  }, now)

  function focusField(name: 'site_address' | 'site_contact' | 'scope_of_work') {
    const el = document.getElementById(uid + name)
    if (!el) return
    el.scrollIntoView({ behavior: 'smooth', block: 'center' })
    el.focus()
  }

  return (
    <div className="flex flex-col gap-4">
      {/* Returns null itself once the job is set up. */}
      <div className="flex min-w-0 flex-col empty:hidden [&_button]:max-lg:min-h-11! [&>section]:rounded-xl [&>section]:border-line [&>section]:bg-surface [&>section]:shadow-card">
        <JobSetupCard job={job} edit={edit} onFocusField={focusField} onGoTab={onGoTab} plan={plan} planRetry={planRetry} />
      </div>
      {/* Phones: what to act on first. From 768 px two columns; from 1280 px a wide column and a side column that
          fill independently, so a tall card never leaves a hole beside a short one. */}
      <div className="grid items-start gap-4 md:grid-cols-2 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] [&>*]:min-w-0">
        <div className="max-md:order-3 md:col-span-2"><ProgressBySystem jobId={id} progress={progress} problems={problems} /></div>
        <div className="flex flex-col gap-4 max-xl:contents [&>*]:min-w-0">
          <div className="max-md:order-4 md:max-xl:col-span-2">
            <LaborBurnCard burn={burn} bidHours={bidHours} pct={pct} bySection={cost ? hoursBySection(cost, progress) : []} now={now} />
          </div>
          <div className="max-md:order-5"><RecentActivity items={activity} now={now} /></div>
        </div>
        <div className="flex flex-col gap-4 max-xl:contents [&>*]:min-w-0">
          <div className="max-md:order-2">
            <JobHealthCard jobId={id} pct={pct} cost={cost} billed={billed.isSuccess ? billed.data.get(id) ?? null : undefined}
              daysLeft={span.end ? workDaysLeft(today, span.end) : null} pastDue={!!span.end && span.end < today && pct < 1} risk={problems[0]?.reason ?? null} />
          </div>
          <div className="max-md:order-1">
            <OpenItems jobId={id} roadblocks={roadblocks.data ?? []} rfis={rfis.data ?? []} requests={requests.data ?? []} unordered={unordered} now={now} />
          </div>
          <div className="max-md:order-6"><EstimateSummary data={data} bidHours={bidHours} acceptedAt={acceptedAt} /></div>
        </div>
      </div>
      <div className="grid gap-4 md:grid-cols-2 md:items-start [&>*]:min-w-0">
        <JobDetails data={data} office={office} uid={uid} edit={edit} onCancel={() => setConfirmCancel(true)} />
        <JobScope data={data} uid={uid} edit={edit} />
      </div>

      <Dialog open={confirmCancel} onOpenChange={setConfirmCancel}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Cancel {jobLabel(job.job_number, job.phase_no)}?</DialogTitle>
          </DialogHeader>
          <p className="text-sm">This cannot be undone. Its techs stop seeing it now{job.estimate ? ', and the estimate can then be revised' : ''}.</p>
          {job.phase_no && (
            <p className="text-sm">The other phases of this project are not affected, and this phase can be accepted again as {jobLabel(job.job_number, job.phase_no)}.</p>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmCancel(false)}>Keep the job</Button>
            <Button
              variant="destructive"
              onClick={() => {
                setConfirmCancel(false)
                edit({ type: 'job.update', patch: { status: 'cancelled' } })
              }}
            >
              Cancel the job
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
