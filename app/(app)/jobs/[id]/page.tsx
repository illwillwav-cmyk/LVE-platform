'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Suspense, use, useMemo } from 'react'
import { FieldLog } from '@/components/job/field-log'
import { FilesTab } from '@/components/job/files-tab'
import { JobDevicesLine } from '@/components/job/job-devices-line'
import { JobRequests } from '@/components/job/material-requests'
import { MaterialsList } from '@/components/job/materials-list'
import { OverviewTab } from '@/components/job/overview-tab'
import { PlanTab } from '@/components/job/plan-tab'
import { ProgressStrip } from '@/components/job/progress-strip'
import { PurchasingPanel } from '@/components/job/purchasing-panel'
import { StockUsed } from '@/components/job/stock-used'
import { ScopeTab } from '@/components/job/scope-tab'
import { ChangeOrdersTab } from '@/components/job/change-orders-tab'
import { CloseoutTab } from '@/components/job/closeout-tab'
import { CostsTab } from '@/components/job/costs-tab'
import { FlowBar } from '@/components/flow-bar'
import { ServiceCallLine } from '@/components/service/service-call-line'
import { LoadError } from '@/components/load-error'
import { Roadblocks } from '@/components/roadblock/roadblock-list'
import { TaskViews } from '@/components/task/task-views'
import { Badge } from '@/components/ui/badge'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { closeoutKey, formatDay, warrantyEnds } from '@/lib/closeout'
import { jobFlow, serviceFlow } from '@/lib/flow'
import { JOB_GROUPS, jobSection } from '@/lib/job-sections'
import { jobPosKey } from '@/lib/purchasing'
import { officeHomeKey } from '@/lib/home'
import { jobLabel, profilesQuery } from '@/lib/job-common'
import { applyJobEdit, estimateJobKey, fetchJob, JOB_GONE, jobKey, saveJobEdit, type JobData, type JobEdit } from '@/lib/jobs'
import { optimisticMutationOptions, useOptimisticData } from '@/lib/optimistic'
import { createClient } from '@/lib/supabase/client'

export default function JobPage({ params, searchParams }: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ tab?: string; materials?: string; visit?: string }>
}) {
  const { id } = use(params)
  const query = use(searchParams)
  const byTask = query.materials === 'task'
  const router = useRouter()
  const queryClient = useQueryClient()
  const key = jobKey(id)
  const mutationKey = useMemo(() => ['job-edit', id], [id])
  const load = useQuery({
    queryKey: key, queryFn: () => fetchJob(createClient(), id), refetchInterval: 15_000,
    retry: (count, error) => error.message !== JOB_GONE && count < 3,
  })
  // Task titles for the "By task" material list. Under the job's key, so it is refreshed with the job.
  const { data: tasks } = useQuery({
    queryKey: [...key, 'task-titles'],
    queryFn: async () => {
      const { data, error } = await createClient().from('tasks').select('id, title').eq('job_id', id).order('sort_order').order('id')
      if (error) throw error
      return data
    },
  })
  const { data: profiles } = useQuery(profilesQuery)
  // Problems for every job; the estimate and its walk only for a job made from one.
  const estId = load.data?.job.estimate_id ?? null
  const flowMeta = useQuery({
    queryKey: ['job-flow-meta', id, estId],
    enabled: !!load.data,
    refetchInterval: 30_000,
    queryFn: async () => {
      const db = createClient()
      const [estRes, walkRes, probRes, visitRes, taskCrewRes] = await Promise.all([
        estId ? db.from('estimates').select('estimate_number, jobber_quote_url').eq('id', estId).maybeSingle() : { data: null },
        estId ? db.from('job_walks').select('id').eq('converted_estimate_id', estId).maybeSingle() : { data: null },
        db.from('roadblocks').select('id', { count: 'exact', head: true }).eq('job_id', id).eq('kind', 'problem').eq('status', 'open'),
        db.from('job_schedules').select('id, job_schedule_assignees(user_id)').eq('job_id', id).neq('status', 'cancelled'),
        db.from('task_assignees').select('user_id', { count: 'exact', head: true }).eq('job_id', id),
      ])
      // Unknown (a failed read) leaves the next step as Close out rather than guessing.
      const plan = visitRes.error || taskCrewRes.error ? null : {
        hasVisit: visitRes.data.length > 0,
        hasCrew: visitRes.data.some((v) => v.job_schedule_assignees.length > 0) || (taskCrewRes.count ?? 0) > 0,
      }
      return {
        est: estRes.data ?? null,
        walk: walkRes.data ?? null,
        openProblems: probRes.count ?? 0,
        plan,
      }
    },
  })
  // Material lines not covered, and a check-in (job_flow_counts). Under the PO key, so a new PO or a status change moves
  // the next step on.
  const counts = useQuery({
    queryKey: [...jobPosKey(id), 'flow-counts'],
    refetchInterval: 30_000,
    queryFn: async () => {
      const { data, error } = await createClient().rpc('job_flow_counts', { p_job_id: id })
      if (error) throw error
      return data[0] ?? null   // none: the job isn't active
    },
  })
  const office = useMemo(() => profiles?.filter((p) => p.role === 'office'), [profiles])
  const data = useOptimisticData<JobData, JobEdit>(key, mutationKey, applyJobEdit)
  const options = optimisticMutationOptions<JobData, JobEdit>({
    queryClient, queryKey: key, mutationKey, apply: applyJobEdit,
    mutationFn: (e) => saveJobEdit(createClient(), id, e),
    // P0001 is a refusal raised by the database in plain words (a cancelled job cannot be reopened).
    errorMessage: (_e, error) => error.message === JOB_GONE || (error.cause as { code?: string } | undefined)?.code === 'P0001'
      ? `Couldn’t save — ${error.message}` : 'Couldn’t save — your change was undone',
  })
  const { mutate } = useMutation({
    ...options,
    onSuccess: (saved, e, ...rest) => {
      options.onSuccess?.(saved, e, ...rest)
      // The jobs list shows these fields, and a cancelled job frees its estimate.
      queryClient.invalidateQueries({ queryKey: ['jobs'] })
      queryClient.invalidateQueries({ queryKey: officeHomeKey })
      if (data?.job.estimate_id && 'status' in e.patch) queryClient.invalidateQueries({ queryKey: estimateJobKey(data.job.estimate_id) })
      if ('status' in e.patch) queryClient.invalidateQueries({ queryKey: closeoutKey(id) }) // reopen or cancel changes what the Closeout tab allows
    },
  })

  const materials = useMemo(() => {
    if (!data || !tasks) return undefined
    const order = new Map(tasks.map((t, i) => [t.id, i]))
    return data.materials
      .map((m) => ({ ...m, task: tasks.find((t) => t.id === m.task_id)?.title ?? 'No task' }))
      .sort((a, b) => (order.get(a.task_id ?? '') ?? Infinity) - (order.get(b.task_id ?? '') ?? Infinity))
  }, [data, tasks])

  if (!data) {
    if (load.error?.message === JOB_GONE) return <p className="text-sm text-muted-foreground">This job does not exist.</p>
    return load.isError ? <LoadError what="the job" onRetry={() => load.refetch()} /> : <p className="text-sm text-muted-foreground">Loading…</p>
  }
  const { job } = data
  const cancelled = job.status === 'cancelled'
  const go = (q: Record<string, string>) => router.replace(`/jobs/${id}?${new URLSearchParams(q)}`, { scroll: false })
  // null while either read is loading or failed: no next step is guessed, and the setup card shows the error
  const plan = flowMeta.data?.plan && counts.isSuccess
    ? { ...flowMeta.data.plan, unordered: counts.data?.unordered_count ?? 0, hasCheckin: counts.data?.has_checkin ?? false } : null
  const planRetry = flowMeta.isError || counts.isError || (flowMeta.isSuccess && !flowMeta.data.plan)
    ? () => { flowMeta.refetch(); counts.refetch() } : undefined
  const flow = jobFlow(
    { id: job.id, status: job.status, estimate_id: job.estimate_id, job_number: job.job_number, phase_no: job.phase_no,
      customer_id: job.customer_id, property_id: job.property_id, setup_hidden: job.setup_hidden },
    flowMeta.data?.walk ?? null,
    flowMeta.data?.est ?? null,
    flowMeta.data?.openProblems ?? 0,
    plan,
  )
  const callFlow = job.kind === 'service' ? serviceFlow(job, flowMeta.data?.plan?.hasVisit ?? null) : null
  const groups = JOB_GROUPS.filter((g) => job.kind === 'install' || g.id !== 'closeout')
  const { group, section: tab } = jobSection(query.tab, groups)   // a service job has no Closeout: ?tab=closeout lands on Overview

  return (
    <div className="flex flex-col gap-3">
      {/* a service call has no walk, estimate or Jobber quote: only its next step */}
      {job.kind === 'install' && <FlowBar flow={flow} />}
      {callFlow?.next && !cancelled && (
        <FlowBar flow={callFlow} onAction={(a) => mutate({ type: 'job.update', patch: a === 'complete' ? { status: 'complete' } : { service_billing: 'invoiced' } })} />
      )}
      <header className="flex flex-wrap items-center gap-3">
        <span className="font-mono text-sm text-muted-foreground">{jobLabel(job.job_number, job.phase_no)}</span>
        <h1 className="min-w-0 text-lg font-semibold break-words">{job.title}</h1>
        <Badge variant="outline" className="capitalize">{job.status}</Badge>
        {job.status === 'complete' && job.warranty_start && (
          <span className="text-sm text-muted-foreground">Warranty to {formatDay(warrantyEnds(job.warranty_start, job.warranty_months))}</span>
        )}
        {job.phase_no && job.project && (
          <Link className="text-sm underline" href={`/estimates/${job.project_estimate_id}`}>Phase {job.phase_no} of project {job.project.title}</Link>
        )}
        <JobDevicesLine job={job} />
        {job.kind === 'service' && <ServiceCallLine job={job} />}
      </header>
      {cancelled && <p role="status" className="rounded-md border bg-muted px-3 py-2 text-sm">This job is cancelled. Nothing on it can be changed.</p>}
      <ProgressStrip jobId={id} unscheduledHref={`/jobs/${id}?tab=plan#unscheduled`} />
      {/* Groups: tabs from 768 px, a select below. Sections: a row that scrolls sideways inside itself, never the page. */}
      <label className="flex flex-col gap-1 text-sm font-medium md:hidden">
        Section of the job
        <select className="h-11 rounded-md border bg-background px-2 text-base" value={group.id} onChange={(e) => go({ tab: jobSection(e.target.value, groups).section })}>
          {groups.map((g) => <option key={g.id} value={g.id}>{g.label}</option>)}
        </select>
      </label>
      <div className="max-md:hidden">
        <Tabs value={group.id} onValueChange={(v) => go({ tab: jobSection(v, groups).section })}>
          <TabsList aria-label="Job">
            {groups.map((g) => <TabsTrigger key={g.id} value={g.id}>{g.label}</TabsTrigger>)}
          </TabsList>
        </Tabs>
      </div>
      {group.sections.length > 1 && (
        <div className="overflow-x-auto">
          <Tabs value={tab} onValueChange={(v) => go({ tab: v })}>
            <TabsList variant="line" aria-label={group.label} className="max-md:h-auto!">
              {group.sections.map(([s, label]) => <TabsTrigger key={s} value={s} className="max-md:h-11! max-md:px-3">{label}</TabsTrigger>)}
            </TabsList>
          </Tabs>
        </div>
      )}

      {tab === 'overview' && <OverviewTab data={data} office={office} edit={mutate} onGoTab={go} plan={plan} planRetry={planRetry} />}
      {tab === 'plan' && <PlanTab jobId={id} readOnly={job.status !== 'active'} jobHrefPrefix="/jobs" newVisit={query.visit === 'new'} />}
      {tab === 'scope' && <ScopeTab jobId={id} baseline={data.baseline} hasEstimate={!!job.estimate_id} />}
      {tab === 'change-orders' && <ChangeOrdersTab data={data} />}
      {tab === 'costs' && <CostsTab jobId={id} />}
      {tab === 'materials' && (
        <div className="flex flex-col gap-4">
          <PurchasingPanel jobId={id} jobCode={jobLabel(job.job_number, job.phase_no)} siteAddress={job.site_address} readOnly={cancelled} profiles={profiles} />
          <StockUsed jobId={id} />
          <JobRequests jobId={id} />
          <Tabs value={byTask ? 'task' : 'all'} onValueChange={(v) => go({ tab, materials: v })}>
            <TabsList>
              <TabsTrigger value="all">All material</TabsTrigger>
              <TabsTrigger value="task">By task</TabsTrigger>
            </TabsList>
          </Tabs>
          {materials ? <MaterialsList jobId={id} rows={materials} mode={byTask ? 'task' : 'all'} /> : <p className="text-sm text-muted-foreground">Loading…</p>}
        </div>
      )}
      {tab === 'tasks' && <TaskViews jobId={id} readOnly={cancelled} />}
      {tab === 'roadblocks' && (
        <Suspense fallback={<p className="text-sm text-muted-foreground">Loading…</p>}>
          <div className="text-sm"><Roadblocks jobId={id} office jobHref={(j) => `/jobs/${j}?tab=roadblocks`} /></div>
        </Suspense>
      )}
      {tab === 'files' && <FilesTab jobId={id} readOnly={cancelled} />}
      {tab === 'field-log' && <FieldLog jobId={id} readOnly={cancelled} />}
      {tab === 'closeout' && job.kind === 'install' && <CloseoutTab jobId={id} />}
    </div>
  )
}
