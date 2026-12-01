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
import { LoadError } from '@/components/load-error'
import { Roadblocks } from '@/components/roadblock/roadblock-list'
import { TaskViews } from '@/components/task/task-views'
import { Badge } from '@/components/ui/badge'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { closeoutKey, formatDay, warrantyEnds } from '@/lib/closeout'
import { jobFlow } from '@/lib/flow'
import { officeHomeKey } from '@/lib/home'
import { jobLabel, profilesQuery } from '@/lib/job-common'
import { applyJobEdit, estimateJobKey, fetchJob, JOB_GONE, jobKey, saveJobEdit, type JobData, type JobEdit } from '@/lib/jobs'
import { optimisticMutationOptions, useOptimisticData } from '@/lib/optimistic'
import { createClient } from '@/lib/supabase/client'

// Costs is office only: this page sits in the office layout, which sends anyone else away.
const TABS = ['Overview', 'Plan', 'Tasks', 'Roadblocks', 'Scope', 'Change orders', 'Costs', 'Materials', 'Files', 'Field log', 'Closeout'] as const
const slug = (t: string) => t.toLowerCase().replace(' ', '-')

export default function JobPage({ params, searchParams }: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ tab?: string; materials?: string }>
}) {
  const { id } = use(params)
  const query = use(searchParams)
  const tab = TABS.map(slug).includes(query.tab ?? '') ? query.tab! : 'overview'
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
      const [estRes, walkRes, probRes] = await Promise.all([
        estId ? db.from('estimates').select('estimate_number, jobber_quote_url').eq('id', estId).maybeSingle() : { data: null },
        estId ? db.from('job_walks').select('id').eq('converted_estimate_id', estId).maybeSingle() : { data: null },
        db.from('roadblocks').select('id', { count: 'exact', head: true }).eq('job_id', id).eq('kind', 'problem').eq('status', 'open'),
      ])
      return {
        est: estRes.data ?? null,
        walk: walkRes.data ?? null,
        openProblems: probRes.count ?? 0,
      }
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
  const flow = jobFlow(
    { id: job.id, status: job.status, estimate_id: job.estimate_id, job_number: job.job_number, phase_no: job.phase_no },
    flowMeta.data?.walk ?? null,
    flowMeta.data?.est ?? null,
    flowMeta.data?.openProblems ?? 0,
  )

  return (
    <div className="flex flex-col gap-3">
      <FlowBar flow={flow} />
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
      </header>
      {cancelled && <p role="status" className="rounded-md border bg-muted px-3 py-2 text-sm">This job is cancelled. Nothing on it can be changed.</p>}
      <ProgressStrip jobId={id} unscheduledHref={`/jobs/${id}?tab=plan#unscheduled`} />
      {/* The bar scrolls sideways inside itself on a phone; the page never does. */}
      <div className="overflow-x-auto">
        <Tabs value={tab} onValueChange={(v) => go({ tab: v })}>
          <TabsList>
            {TABS.map((t) => <TabsTrigger key={t} value={slug(t)}>{t}</TabsTrigger>)}
          </TabsList>
        </Tabs>
      </div>

      {tab === 'overview' && <OverviewTab data={data} office={office} edit={mutate} onGoTab={(t) => go({ tab: t })} />}
      {tab === 'plan' && <PlanTab jobId={id} readOnly={job.status !== 'active'} jobHrefPrefix="/jobs" />}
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
      {tab === 'closeout' && <CloseoutTab jobId={id} />}
    </div>
  )
}
