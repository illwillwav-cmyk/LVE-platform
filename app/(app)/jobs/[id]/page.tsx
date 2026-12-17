'use client'

import { DeleteRecordButton } from '@/components/trash/delete-record-button'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Calendar, FileText, Map as MapIcon, MapPin, Smartphone } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Suspense, use, useMemo } from 'react'
import { FieldLog } from '@/components/job/field-log'
import { FilesTab } from '@/components/job/files-tab'
import { JobDevicesLine } from '@/components/job/job-devices-line'
import { JobStatusChip } from '@/components/job/job-preview'
import { JobRequests } from '@/components/job/material-requests'
import { MaterialsList } from '@/components/job/materials-list'
import { OverviewTab } from '@/components/job/overview-tab'
import { PlanTab } from '@/components/job/plan-tab'
import { DropRfi } from '@/components/plans/drop-rfi'
import { JobPlans } from '@/components/plans/job-plans'
import { UploadPlans } from '@/components/plans/upload-plans-dialog'
import { ProgressStrip, useJobHub } from '@/components/job/progress-strip'
import { PurchasingPanel } from '@/components/job/purchasing-panel'
import { StockUsed } from '@/components/job/stock-used'
import { ScopeTab } from '@/components/job/scope-tab'
import { ChangeOrdersTab } from '@/components/job/change-orders-tab'
import { CloseoutTab } from '@/components/job/closeout-tab'
import { CostsTab } from '@/components/job/costs-tab'
import { DevicesTab } from '@/components/job/devices-tab'
import { FlowBar } from '@/components/flow-bar'
import { ServiceCallLine } from '@/components/service/service-call-line'
import { LoadError } from '@/components/load-error'
import { RfiList } from '@/components/rfi/rfi-list'
import { Roadblocks } from '@/components/roadblock/roadblock-list'
import { OpenTaskButton, TaskViews } from '@/components/task/task-views'
import { meQuery } from '@/components/tech/check-in-card'
import { Button } from '@/components/ui/button'
import { MonoId, StatusChip } from '@/components/ui/status-chip'
import { CARD, CARD_PILL, PageHead, StudioPage, TOUCH } from '@/components/ui/studio-page'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useReadOnly } from '@/components/view-as/context'
import { closeoutKey, formatDay, warrantyEnds } from '@/lib/closeout'
import { jobFlow, serviceFlow } from '@/lib/flow'
import { milestoneViews, nextMilestone } from '@/lib/hub'
import { planSpan } from '@/lib/job-overview'
import { JOB_GROUPS, jobSection } from '@/lib/job-sections'
import { jobPosKey } from '@/lib/purchasing'
import { officeHomeKey } from '@/lib/home'
import { jobLabel, profilesQuery } from '@/lib/job-common'
import { applyJobEdit, estimateJobKey, fetchJob, JOB_GONE, jobKey, saveJobEdit, type JobData, type JobEdit } from '@/lib/jobs'
import { formatCents } from '@/lib/money'
import { optimisticMutationOptions, useOptimisticData } from '@/lib/optimistic'
import { fetchRfiList, rfiListKey } from '@/lib/rfi-queries'
import { toLocalDateKey } from '@/lib/schedule'
import { createClient } from '@/lib/supabase/client'

export default function JobPage({ params, searchParams }: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ tab?: string; materials?: string; visit?: string }>
}) {
  const { id } = use(params)
  const query = use(searchParams)
  const byTask = query.materials === 'task'
  const router = useRouter()
  const viewing = useReadOnly().readOnly
  const { data: me } = useQuery(meQuery)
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
        estId ? db.from('estimates').select('estimate_number, jobber_quote_url, accepted_at').eq('id', estId).maybeSingle() : { data: null },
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
  const hub = useJobHub(id)
  // The RFIs tab's own read: its open count goes on the tab.
  const rfis = useQuery({
    queryKey: rfiListKey(estId, id), enabled: !!load.data,
    queryFn: () => fetchRfiList(createClient(), { estimateId: estId, jobId: id }),
  })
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
    if (load.error?.message === JOB_GONE) return <p className="text-sm text-ink-muted">This job does not exist.</p>
    return load.isError ? <LoadError what="the job" onRetry={() => load.refetch()} /> : <p className="text-sm text-ink-muted">Loading…</p>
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
  const plans = tab === 'plans'

  // The header: the estimate, the plans and the field view; the contract, the planned dates, the PM and the milestone.
  const actions = [
    job.estimate && { label: `Estimate E-${job.estimate.estimate_number}`, href: `/estimates/${job.estimate.id}?version=${job.baseline_version_id}`, icon: FileText },
    { label: 'Plans', href: `/jobs/${id}?tab=plans`, icon: MapIcon },
    job.status === 'active' && { label: 'Field view', href: `/field/jobs/${id}`, icon: Smartphone, red: true },   // the field page refuses other jobs
  ].filter((a): a is { label: string; href: string; icon: typeof FileText; red?: boolean } => !!a)
  const contractCents = data.baseline.reduce((a, b) => a + b.sell_cents, 0)
  const span = planSpan(hub.data ?? { milestones: [], visits: [] })
  const spanDay = (key: string | null, year = false) => key
    ? new Date(`${key}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', ...(year ? { year: 'numeric' } : {}) }) : '—'
  const pmName = profiles?.find((p) => p.id === job.pm_id)?.full_name
  const pm = job.pm_id ? pmName || '…' : null
  const views = hub.data ? milestoneViews(hub.data.milestones, hub.data.tasks, toLocalDateKey(new Date())).milestones : []
  const nextM = nextMilestone(views)
  const reached = views.filter((m) => m.reached_on).at(-1)
  const milestone = nextM ? (reached ? `${reached.title} → ${nextM.title}` : nextM.title) : null
  const openTasks = hub.data?.tasks.filter((t) => t.status !== 'done').length ?? 0
  const openProblems = flowMeta.data?.openProblems ?? 0
  const openRfis = rfis.data?.filter((r) => r.status === 'sent').length ?? 0
  // Counts are aria-hidden, so each tab's name stays its label; the title says it in words.
  const groupCount: Record<string, { n: number; title: string } | undefined> = {
    'plan-group': { n: openTasks, title: `${openTasks} open task${openTasks === 1 ? '' : 's'}` },
    field: { n: openProblems, title: `${openProblems} open problem${openProblems === 1 ? '' : 's'}` },
  }

  return (
    // Plans: the workspace takes the rest of the view (no flow bar or meta line; a compact title), see JobPlans' fill.
    <StudioPage className={plans ? 'gap-3 lg:h-[calc(100dvh-3rem)] lg:min-h-0' : 'gap-3'}>
      {/* a service call has no walk, estimate or Jobber quote: only its next step */}
      {job.kind === 'install' && !plans && <FlowBar flow={flow} />}
      {callFlow?.next && !cancelled && !plans && (
        <FlowBar flow={callFlow} onAction={(a) => mutate({ type: 'job.update', patch: a === 'complete' ? { status: 'complete' } : { service_billing: 'invoiced' } })} />
      )}
      <header>
        <PageHead
          eyebrow={<><MonoId>{jobLabel(job.job_number, job.phase_no)}</MonoId><span className="min-w-0 break-words">{job.customer_name}</span></>}
          title={job.title}
          compact={plans}
          actions={<>{actions.length > 0 && (
            // A row of equal buttons on a phone, the icon over the label; beside the title from 640 px.
            <div className={`grid w-full gap-2 sm:flex sm:w-auto ${actions.length === 3 ? 'grid-cols-3' : actions.length === 2 ? 'grid-cols-2' : 'grid-cols-1'}`}>
              {actions.map((a) => (
                <Button key={a.label} variant={a.red ? 'default' : 'outline'} size="sm" nativeButton={false} render={<Link href={a.href} />}
                  className={`${TOUCH} max-sm:h-auto max-sm:flex-col max-sm:gap-0.5 max-sm:py-1.5 max-sm:text-base max-sm:whitespace-normal ${a.red ? 'bg-brand-red text-white hover:bg-brand-red/90' : ''}`}>
                  <a.icon aria-hidden />{a.label}
                </Button>
              ))}
            </div>
          )}
          {!plans && <DeleteRecordButton kind="job" id={job.id} name={`${jobLabel(job.job_number, job.phase_no)} · ${job.title}`}
            inJobber={!!job.jobber_job_id} backTo={job.kind === 'service' ? '/service' : '/jobs'} />}</>}
          meta={!plans && (
            <>
              {job.site_address && <span className="inline-flex min-w-0 items-center gap-1 break-words max-sm:text-base"><MapPin aria-hidden className="size-3.5 shrink-0" />{job.site_address}</span>}
              {data.baseline.length > 0 && <span className="max-sm:text-base">Contract <b className="text-ink tabular-nums">{formatCents(contractCents).replace(/\.00$/, '')}</b></span>}
              {(span.start || span.end) && (
                <span className="inline-flex items-center gap-1 max-sm:text-base"><Calendar aria-hidden className="size-3.5" /><b className="text-ink">{spanDay(span.start)}</b> → <b className="text-ink">{spanDay(span.end, true)}</b></span>
              )}
              {pm && <span className="max-sm:text-base">PM <b className="text-ink">{pm}</b></span>}
              <JobStatusChip status={job.status} />
              {milestone && <StatusChip tone="prog" className="max-w-full min-w-0 shrink"><span className="truncate">{milestone}</span></StatusChip>}
              {job.status === 'complete' && job.warranty_start && (
                <span>Warranty to {formatDay(warrantyEnds(job.warranty_start, job.warranty_months))}</span>
              )}
              {job.phase_no && job.project && (
                <Link className="inline-flex items-center underline max-lg:min-h-11!" href={`/estimates/${job.project_estimate_id}`}>Phase {job.phase_no} of project {job.project.title}</Link>
              )}
              <JobDevicesLine job={job} />
              {job.kind === 'service' && <ServiceCallLine job={job} />}
            </>
          )}
        />
      </header>
      {cancelled && <p role="status" className="rounded-xl border border-line bg-status-todo-50 px-3 py-2 text-sm text-status-todo-ink">This job is cancelled. Nothing on it can be changed.</p>}
      {/* Groups: tabs from 768 px, a select below. Sections: a row that scrolls sideways inside itself, never the page. */}
      <label className="flex flex-col gap-1 text-sm font-medium md:hidden">
        Section of the job
        <select className="h-11 rounded-md border border-line bg-surface px-2 text-base" value={group.id} onChange={(e) => go({ tab: jobSection(e.target.value, groups).section })}>
          {groups.map((g) => <option key={g.id} value={g.id}>{g.label}</option>)}
        </select>
      </label>
      <div className="max-md:hidden">
        <Tabs value={group.id} onValueChange={(v) => go({ tab: jobSection(v, groups).section })}>
          <TabsList variant="line" aria-label="Job" className="h-auto! w-full justify-start gap-5 border-b border-line">
            {groups.map((g) => (
              <TabsTrigger key={g.id} value={g.id} title={groupCount[g.id]?.title}
                className="flex-none px-0.5 pb-2.5 text-ink-muted data-active:text-ink max-lg:min-h-11! pointer-coarse:min-h-11!">
                {g.label}
                {!!groupCount[g.id]?.n && <span aria-hidden className={CARD_PILL}>{groupCount[g.id]!.n}</span>}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      </div>
      {group.sections.length > 1 && (
        <div className="overflow-x-auto">
          <Tabs value={tab} onValueChange={(v) => go({ tab: v })}>
            <TabsList aria-label={group.label} className="max-md:h-auto!">
              {group.sections.map(([s, label]) => (
                <TabsTrigger key={s} value={s} title={s === 'rfis' && openRfis ? `${openRfis} open RFI${openRfis === 1 ? '' : 's'}` : undefined} className="px-2.5 max-md:h-11! max-md:px-3">
                  {label}
                  {s === 'rfis' && openRfis > 0 && <span aria-hidden className={CARD_PILL}>{openRfis}</span>}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        </div>
      )}

      {tab === 'overview' && (
        <OverviewTab data={data} office={office} edit={mutate} onGoTab={go} plan={plan} planRetry={planRetry} hub={hub.data}
          unordered={counts.data?.unordered_count ?? 0} acceptedAt={flowMeta.data?.est?.accepted_at ?? null} />
      )}
      {plans && (
        // From 1024 px the workspace runs to the shell's edges under the tabs, white, like the mockup's .pl.
        <div className="flex min-h-0 flex-col lg:-mx-6 lg:-mb-6 lg:flex-1 lg:border-t lg:border-line lg:bg-surface">
          <JobPlans jobId={id} estimateId={job.estimate_id} role="office" me={me} readOnly={job.status !== 'active' || viewing} fill inspect
            uploads={<UploadPlans jobId={id} readOnly={job.status !== 'active' || viewing} />}
            dropRfi={(at, close) => <DropRfi at={at} jobId={id} estimateId={job.estimate_id} onClose={close} />}
            taskBody={(pin) => pin.task_id && <OpenTaskButton jobId={id} taskId={pin.task_id} canDelete readOnly={cancelled || viewing} />} />
        </div>
      )}
      {/* Closeout is built from Studio cards, so it sits on the grey canvas itself. */}
      {tab === 'closeout' && job.kind === 'install' && <CloseoutTab jobId={id} propertyId={job.property_id} openProblems={openProblems} />}
      {tab === 'devices' && <DevicesTab job={job} />}
      {tab !== 'overview' && tab !== 'plans' && tab !== 'closeout' && tab !== 'devices' && (
        // The tabs not restyled for Studio sit on white, as they were built: their muted text is too faint on the grey canvas.
        <div className={`${CARD} min-w-0 max-sm:p-3`}>
          {/* The progress strip, on the two sections about the work's progress. */}
          {(tab === 'tasks' || tab === 'plan') && <div className="mb-4"><ProgressStrip jobId={id} unscheduledHref={`/jobs/${id}?tab=plan#unscheduled`} /></div>}
          {tab === 'plan' && <PlanTab jobId={id} readOnly={job.status !== 'active'} jobHrefPrefix="/jobs" newVisit={query.visit === 'new'} />}
          {tab === 'scope' && <ScopeTab jobId={id} baseline={data.baseline} hasEstimate={!!job.estimate_id} />}
          {tab === 'change-orders' && <ChangeOrdersTab data={data} />}
          {tab === 'costs' && <CostsTab jobId={id} />}
          {tab === 'materials' && (
            <div className="flex flex-col gap-4">
              <PurchasingPanel jobId={id} jobCode={jobLabel(job.job_number, job.phase_no)} siteAddress={job.site_address} readOnly={cancelled || viewing} profiles={profiles} />
              <StockUsed jobId={id} />
              <JobRequests jobId={id} />
              <Tabs value={byTask ? 'task' : 'all'} onValueChange={(v) => go({ tab, materials: v })}>
                <TabsList>
                  <TabsTrigger value="all">All material</TabsTrigger>
                  <TabsTrigger value="task">By task</TabsTrigger>
                </TabsList>
              </Tabs>
              {materials ? (
                <MaterialsList jobId={id} rows={materials} mode={byTask ? 'task' : 'all'} ordering={{
                  readOnly: cancelled || viewing,
                  onChanged: () => {
                    queryClient.invalidateQueries({ queryKey: key })
                    queryClient.invalidateQueries({ queryKey: [...jobPosKey(id), 'flow-counts'] })
                    queryClient.invalidateQueries({ queryKey: officeHomeKey })
                  },
                }} />
              ) : <p className="text-sm text-ink-muted">Loading…</p>}
            </div>
          )}
          {tab === 'tasks' && <TaskViews jobId={id} readOnly={cancelled} />}
          {tab === 'roadblocks' && (
            <Suspense fallback={<p className="text-sm text-ink-muted">Loading…</p>}>
              <div className="text-sm"><Roadblocks jobId={id} office jobHref={(j) => `/jobs/${j}?tab=roadblocks`} /></div>
            </Suspense>
          )}
          {tab === 'files' && <FilesTab jobId={id} readOnly={cancelled} />}
          {tab === 'rfis' && <RfiList jobId={id} estimateId={job.estimate_id} />}
          {tab === 'field-log' && <FieldLog jobId={id} readOnly={cancelled} />}
        </div>
      )}
    </StudioPage>
  )
}
