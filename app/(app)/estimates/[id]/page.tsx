'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { use, useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { customersQuery } from '@/components/customer-picker'
import type { AddRequest } from '@/components/estimate/add-line-box'
import { CustomerDialog, ReviseDialog, SimilarQuoteDialog, TemplateNameDialog } from '@/components/estimate/estimate-dialogs'
import { LiveProvider } from '@/components/estimate/estimate-live'
import { EstimateHeader } from '@/components/estimate/estimate-header'
import { LinesView } from '@/components/estimate/lines-view'
import { ProposalForm } from '@/components/estimate/proposal-form'
import { RfiList } from '@/components/rfi/rfi-list'
import { SummaryTable } from '@/components/estimate/summary-table'
import { TotalsBar } from '@/components/estimate/totals-bar'
import { useCheckActions, useChecks } from '@/components/estimate/use-checks'
import { useEstimateEditor, type EstimateView } from '@/components/estimate/use-estimate-editor'
import { useRevise } from '@/components/estimate/use-revise'
import { useValueCache } from '@/components/estimate/use-value-cache'
import { LoadError } from '@/components/load-error'
import { ProjectView } from '@/components/project/project-view'
import { TakeoffView } from '@/components/takeoff/takeoff-view'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import type { CheckResult } from '@/lib/checks'
import { extraLabourEdits } from '@/lib/estimate-data'
import { fetchProposalSignature, signatureKey } from '@/lib/e-signing'
import { estimateFlow } from '@/lib/flow'
import { jobLabel } from '@/lib/job-common'
import { estimateJobKey, fetchEstimateJob } from '@/lib/jobs'
import { assembliesQuery, itemsQuery, labourClassesQuery } from '@/lib/library'
import { formatHours } from '@/lib/money'
import { activeSpecialCosts, fetchSpecialCosts, specialCostsKey } from '@/lib/special-costs'
import { deleteProblem } from '@/lib/rfi'
import { createClient } from '@/lib/supabase/client'

const officeUsersQuery = {
  queryKey: ['office-users'],
  queryFn: async () => {
    const { data, error } = await createClient().from('profiles').select('id, full_name').eq('role', 'office').order('full_name')
    if (error) throw error
    return data
  },
}

export default function EstimatePage({ params, searchParams }: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ version?: string; tab?: string; accept?: string }>
}) {
  const { id } = use(params)
  const { version: versionId, tab, accept: acceptParam } = use(searchParams)
  const router = useRouter()
  const queryClient = useQueryClient()
  const [view, setView] = useState<EstimateView>(tab === 'proposal' || tab === 'rfis' ? tab : 'lines')
  const { mutationKey, load, data, edit, totals, readOnly, live } = useEstimateEditor(id, versionId, view)

  const { data: classes, ...classesLoad } = useQuery(labourClassesQuery)
  const { data: users } = useQuery(officeUsersQuery)
  const [pickingCustomer, setPickingCustomer] = useState(false)
  const { data: customers } = useQuery({ ...customersQuery, enabled: pickingCustomer })
  const { data: items } = useQuery(itemsQuery)
  const { data: assemblies } = useQuery(assembliesQuery)
  // The estimate's live job: undefined while loading, null when there is none.
  const { data: job } = useQuery({ queryKey: estimateJobKey(id), queryFn: () => fetchEstimateJob(createClient(), id) })
  const { data: walk } = useQuery({
    queryKey: ['estimate-walk', id],
    queryFn: async () => {
      const { data, error } = await createClient().from('job_walks').select('id, title').eq('converted_estimate_id', id).maybeSingle()
      if (error) throw error
      return data
    },
  })
  // Started from a customer request: its notes stay in view while estimating.
  const { data: request } = useQuery({
    queryKey: ['estimate-request', id],
    queryFn: async () => {
      const { data, error } = await createClient().from('customer_requests').select('id, request_number, what_for, notes')
        .eq('estimate_id', id).order('created_at').limit(1).maybeSingle()
      if (error) throw error
      return data
    },
  })
  // A phase names its project above the header: read by id, not embedded (the self foreign key).
  const parentId = load.data?.estimate.parent_estimate_id
  const { data: parent } = useQuery({
    queryKey: ['estimate-parent', parentId],
    enabled: !!parentId,
    queryFn: async () => {
      const { data, error } = await createClient().from('estimates').select('id, estimate_number, title').eq('id', parentId!).single()
      if (error) throw error
      return data
    },
  })
  // Create similar quote: the new quote names the one it came from (by id, not embedded: the self foreign keys).
  const copiedFromId = load.data?.estimate.copied_from
  const { data: copiedFrom } = useQuery({
    queryKey: ['estimate-copied-from', copiedFromId],
    enabled: !!copiedFromId,
    queryFn: async () => {
      const { data, error } = await createClient().from('estimates').select('id, estimate_number').eq('id', copiedFromId!).maybeSingle()
      if (error) throw error
      return data
    },
  })
  const [similarOpen, setSimilarOpen] = useState(false)
  const createSimilar = useMutation({
    mutationFn: async (v: { customerId: string; propertyId: string | null; title: string }) => {
      const { data, error } = await createClient().rpc('copy_estimate', {
        p_estimate_id: id, p_customer_id: v.customerId, p_property_id: v.propertyId as string, p_title: v.title,
      })
      if (error) throw error
      return data
    },
    onSuccess: (newId) => {
      queryClient.invalidateQueries({ queryKey: ['estimates'] })
      setSimilarOpen(false)
      router.push(`/estimates/${newId}`)
    },
    onError: (e) => toast.error(`Couldn’t create the quote: ${e.message}`),
  })
  // A change order's job: its flow bar's job step and the banner above the header.
  const coJobId = load.data?.estimate.change_order_job_id
  const { data: coJob } = useQuery({
    queryKey: ['estimate-co-job', coJobId],
    enabled: !!coJobId,
    queryFn: async () => {
      const { data, error } = await createClient().from('jobs').select('id, job_number, phase_no, title').eq('id', coJobId!).single()
      if (error) throw error
      return data
    },
  })
  // Special costs (office only; anyone else reads none): new item lines take this customer's, and older lines are flagged,
  // including ones priced at another customer's (every customer's are read for that, so a customer change is caught).
  const customerId = data?.estimate.customer_id ?? null
  const { data: specialRows } = useQuery({
    queryKey: [...specialCostsKey, 'all'],
    queryFn: () => fetchSpecialCosts(createClient()),
  })
  const [today] = useState(() => new Date())
  const library = useMemo(() => ({
    items: items ?? [], assemblies: assemblies ?? [],
    specialCosts: activeSpecialCosts(customerId, specialRows ?? [], today),
    anySpecialCosts: specialRows ?? [],
  }), [items, assemblies, customerId, specialRows, today])
  const checks = useChecks(data, totals)
  const checkActions = useCheckActions(id)
  useValueCache({ id, versionId, data, totals, readOnly, mutationKey })

  const [settingsOpen, setSettingsOpen] = useState(false)
  const [checksOpen, setChecksOpen] = useState(false)
  // A check's Fix: open a section's add-line box, or focus a grid cell. n makes a repeat of the same Fix count.
  const [addRequest, setAddRequest] = useState<(AddRequest & { sectionId: string }) | null>(null)
  const [gridFocus, setGridFocus] = useState<{ lineId: string; col: string; n: number } | null>(null)
  const [activeLineId, setActiveLineId] = useState<string | null>(null)   // the takeoff item; kept here so the Lines tab can open Takeoff on a line
  const [templateName, setTemplateName] = useState<string | null>(null)
  const [acceptOpen, setAcceptOpen] = useState(false)
  // Who signed the current version's proposal (the Signed banner's read): the flow bar's next step is then Accept.
  const signedVersionId = data?.isCurrent && data.version.locked_at ? data.version.id : null
  const signatureRead = useQuery({
    queryKey: signatureKey(signedVersionId ?? ''),
    queryFn: () => fetchProposalSignature(createClient(), signedVersionId!),
    enabled: !!signedVersionId,
  })
  const signature = signatureRead.data
  // Home's Accept and the bell's Signed notice open here with ?accept=1: the Accept dialog, once per link, on an open
  // proposal whose current version was signed. A stale notice (the estimate revised since) opens nothing.
  const acceptable = !!data?.isCurrent && (data.estimate.status === 'sent' || data.estimate.status === 'viewed') && !!signature
  const settled = !!data && (!signedVersionId || signatureRead.isFetched)
  const [acceptHandled, setAcceptHandled] = useState(false)
  if (acceptParam !== '1' && acceptHandled) setAcceptHandled(false)   // the link was used: the next one opens it again
  if (acceptParam === '1' && settled && !acceptHandled) {   // set while rendering, so the dialog opens with the page
    setAcceptHandled(true)
    if (acceptable) setAcceptOpen(true)
  }
  useEffect(() => {
    if (acceptParam === '1' && acceptHandled) router.replace(`/estimates/${id}`, { scroll: false })   // a reload doesn't open it again
  }, [acceptParam, acceptHandled, id, router])
  const revise = useRevise(id)

  const saveTemplate = useMutation({
    mutationFn: async (name: string) => {
      const { error } = await createClient().rpc('create_estimate', { p_title: name, p_source_estimate_id: id, p_is_template: true })
      if (error) throw error
    },
    onSuccess: () => {
      setTemplateName(null)
      toast.success('Template saved')
      queryClient.invalidateQueries({ queryKey: ['estimates'] })
    },
    onError: () => toast.error('Couldn’t save the template'),
  })
  const deleteTemplate = useMutation({
    mutationFn: async () => {
      const { data, error } = await createClient().from('estimates').delete().eq('id', id).select('id')
      if (error) throw error
      if (!data.length) throw new Error('Not deleted')
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['estimates'] })
      router.push('/estimates')
    },
    onError: (e) => toast.error(deleteProblem(e) ?? 'Couldn’t delete the template'),
  })

  if (!data || !totals) {
    return load.isError ? <LoadError what="the estimate" onRetry={() => load.refetch()} /> : <p className="text-sm text-muted-foreground">Loading…</p>
  }

  const { estimate: est } = data
  if (est.is_project) return <ProjectView id={id} tab={tab} />

  function openTakeoff(lineId: string) {
    setActiveLineId(lineId)
    setView('takeoff')
  }

  function fix(r: CheckResult) {
    const f = r.fix
    if (!f) return
    if (f.kind === 'takeoff') return openTakeoff(f.lineId)
    setView('lines')
    if (f.kind === 'add') setAddRequest({ sectionId: f.sectionId, filterType: f.deviceType, quantity: f.quantity, n: Date.now() })
    else setGridFocus({ lineId: f.lineId, col: f.col, n: Date.now() })
  }

  function addExtraLabour(hoursOverride?: number, labelOverride?: string, classIdOverride?: string) {
    const hrs = hoursOverride ?? Number.NaN
    const edits = extraLabourEdits(data!, {
      hours: hrs,
      label: labelOverride ?? 'Additional Labor',
      classId: classIdOverride ?? null,
      classes: classes ?? [],
    })
    if (edits.length === 0) {
      toast.error('Enter a positive number of hours')
      return
    }
    for (const e of edits) edit(e)
    toast.success(`Added ${formatHours(hrs)} hr${hrs === 1 ? '' : 's'} to Additional Labor`)
  }

  const flow = estimateFlow(
    {
      id: est.id,
      status: est.status,
      is_template: est.is_template,
      parent_estimate_id: est.parent_estimate_id,
      estimate_number: est.estimate_number,
      jobber_quote_url: est.jobber_quote_url,
      change_order_job_id: est.change_order_job_id,
      change_order_no: est.change_order_no,
    },
    walk ? { id: walk.id } : null,
    est.change_order_job_id
      ? coJob ? { id: coJob.id, job_number: coJob.job_number, phase_no: coJob.phase_no } : null
      : job ? { id: job.id, job_number: job.job_number, phase_no: job.phase_no } : null,
    signature?.signer_name ?? null,
  )

  return (
    <LiveProvider value={live}>
    <div className="flex flex-col gap-3">
      {coJob && (
        <Link className="text-sm underline" href={`/jobs/${coJob.id}?tab=change-orders`}>
          Change order {est.change_order_no} for {jobLabel(coJob.job_number, coJob.phase_no)} · {coJob.title}
        </Link>
      )}
      <EstimateHeader
        id={id} data={data} readOnly={readOnly} edit={edit} flow={flow} walk={walk} parent={parent} job={job}
        users={users} customers={customers} revising={revise.revising} startRevise={revise.startRevise}
        acceptOpen={acceptOpen} onAcceptOpenChange={setAcceptOpen} onSend={() => setView('proposal')}
        onPickCustomer={() => setPickingCustomer(true)} onSaveTemplate={() => setTemplateName(est.title)}
        onDeleteTemplate={() => deleteTemplate.mutate()}
        onCreateSimilar={() => setSimilarOpen(true)} copiedFrom={copiedFrom}
      />

      {request && (
        <aside aria-label="From the request" className="rounded-md border bg-muted/30 p-3 text-sm">
          <Link className="font-medium underline" href={`/requests?open=${request.id}`}>Request R-{request.request_number}</Link>
          {request.what_for && <span>: {request.what_for}</span>}
          {request.notes && <p className="mt-1 break-words whitespace-pre-wrap">{request.notes}</p>}
        </aside>
      )}

      <TotalsBar
        id={id} data={data} totals={totals} checks={checks} checksOpen={checksOpen}
        onChecks={() => { setChecksOpen((o) => !o); setView('lines') }}
        settingsOpen={settingsOpen} onSettings={() => setSettingsOpen((o) => !o)}
      />

      <Tabs value={view} onValueChange={(v) => setView(v as EstimateView)}>
        <TabsList>
          <TabsTrigger value="lines">Lines</TabsTrigger>
          {!est.is_template && <TabsTrigger value="takeoff">Takeoff</TabsTrigger>}
          <TabsTrigger value="summary">Summary</TabsTrigger>
          {!est.is_template && <TabsTrigger value="proposal">Proposal</TabsTrigger>}
          {!est.is_template && <TabsTrigger value="rfis">RFIs</TabsTrigger>}
        </TabsList>
      </Tabs>

      {classesLoad.isError && !classes && <LoadError what="labor classes" onRetry={() => classesLoad.refetch()} />}
      {view === 'takeoff' && !est.is_template && (
        <TakeoffView data={data} totals={totals} library={library} readOnly={readOnly} edit={edit}
          activeLineId={activeLineId} onActiveLine={setActiveLineId} />
      )}
      {view === 'summary' && classes && <SummaryTable data={data} totals={totals} classes={classes} />}
      {view === 'proposal' && !est.is_template && <ProposalForm data={data} totals={totals} classes={classes} onAddExtraLabour={addExtraLabour} onFix={fix} />}
      {view === 'rfis' && !est.is_template && <RfiList estimateId={id} />}
      {/* The settings panel sits beside the lines on a wide screen and above them on a narrow one. */}
      {view === 'lines' && (
        <LinesView
          data={data} totals={totals} classes={classes} library={library} readOnly={readOnly} edit={edit}
          checks={checks} checkActions={checkActions} checksOpen={checksOpen} settingsOpen={settingsOpen}
          addRequest={addRequest} gridFocus={gridFocus} onFix={fix} onOpenTakeoff={openTakeoff}
          onAddExtraLabour={addExtraLabour}
        />
      )}

      <ReviseDialog confirmRevise={revise.confirmRevise} pending={revise.pending} onCancel={revise.cancel} onConfirm={revise.confirm} />
      <TemplateNameDialog templateName={templateName} pending={saveTemplate.isPending} onChange={setTemplateName} onClose={() => setTemplateName(null)} onSave={(n) => saveTemplate.mutate(n)} />
      {similarOpen && (
        <SimilarQuoteDialog title={est.title} pending={createSimilar.isPending} onClose={() => setSimilarOpen(false)}
          onCreate={(v) => createSimilar.mutate(v)} />
      )}
      <CustomerDialog open={pickingCustomer} customerId={est.customer_id} propertyId={est.property_id} onOpenChange={setPickingCustomer}
        onChange={(v) => edit({ type: 'estimate.update', patch: { customer_id: v.customerId, property_id: v.propertyId } })} />
    </div>
    </LiveProvider>
  )
}
