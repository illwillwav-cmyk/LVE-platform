'use client'

import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { useRouter } from 'next/navigation'
import { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { ApproveChangeOrderDialog } from '@/components/estimate/approve-change-order-dialog'
import { EstimateCheckWarnings } from '@/components/estimate/check-warnings'
import { JobberJobSelect } from '@/components/job/jobber-job-picker'
import { JobNumberField } from '@/components/job/job-number-field'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import {
  acceptedValueCents, applyEdit, estimateKey, fetchEstimateData, toPricingInput, type EstimateData, type EstimateEdit, type EstimateRow,
} from '@/lib/estimate-data'
import { PHOENIX } from '@/lib/az-clock'
import { fetchProposalSignature, signatureKey } from '@/lib/e-signing'
import { buildJobPayload, crewTextWarnings, samePayload } from '@/lib/job-baseline'
import { jobLabel } from '@/lib/job-common'
import { fetchNextJobNumber, fetchProjectJobNumber, jobNumberInput, jobNumberRefusal, jobNumberWarning } from '@/lib/job-number'
import { fetchUnlinkedJobberJobs, type UnlinkedJobberJob } from '@/lib/jobber-jobs'
import { estimateJobKey, fetchEstimateJob } from '@/lib/jobs'
import { formatCents } from '@/lib/money'
import { useOptimisticData } from '@/lib/optimistic'
import { priceEstimate } from '@/lib/pricing'
import { createClient } from '@/lib/supabase/client'

type Status = EstimateRow['status']
const STATUSES: Status[] = ['draft', 'sent', 'viewed', 'accepted', 'declined', 'expired']

// The database's refusals (accept_estimate, create_job and the estimate guard triggers), in words the office can act on.
// 'job number is already in use' is not here: jobNumberRefusal answers it under the Job number box.
const REFUSALS: Record<string, string> = {
  'estimate is already accepted': 'This estimate is already accepted.',
  'estimate has no current version': 'This estimate has no version to accept.',
  'not an alternate section of the current version': 'One of the ticked alternates is no longer an alternate on this version. Reload and try again.',
  'an accepted estimate needs a locked current version and accepted_at': 'Mark an estimate Accepted from the Accept dialog.',
  'an accepted estimate cannot change its acceptance': 'This estimate is accepted. Move it out of Accepted first.',
  'estimate not found': 'This estimate no longer exists.',
  'current version is not locked': 'This version can still be edited, so it needs no revision. Reload to see it.',
  'estimate changed': 'This estimate was just changed by someone else. Check it and try again.',
  'estimate has a job': 'This estimate has a running job. Add a change order on the job instead.',
  'estimate is not accepted': 'This estimate is not accepted any more. Reload and try again.',
  'baseline does not match the accepted sections': 'The estimate changed while you were accepting it. Reload and try again.',
  'baseline does not match the accepted value': 'The estimate’s stored value no longer matches its pricing. Move it out of Accepted and accept it again.',
  'material outside the accepted sections': 'The estimate changed while you were accepting it. Reload and try again.',
  'job number must be a whole number from 1 to 999999': 'Job numbers run from 1 to 999999.',
  'project not found': 'This project no longer exists.',
  'a project estimate has no lines of its own': 'A project holds no lines itself. Add them to a phase.',
  'project and phase links cannot change': 'A phase cannot be moved or renumbered.',
  'this project already has a job number': 'This project was just given a job number by someone else. Close this and accept again.',
  'phases do not match the project\'s open phases': 'A phase changed while you were accepting. Reload and try again.',
  'project has no open phase': 'Every phase is already accepted, declined or expired.',
  'a phase has a different customer from the project': 'A phase has a different customer from the project. Set it to match first.',
  'job is not active': 'This job isn’t active. Change orders can only be added to or approved on an active job.',
  'change order is approved': 'This change order is approved. Make a new change order for further changes.',
  'approve a change order from its job': 'Approve a change order with Approve change order.',
  'a change order is approved on its job': 'A change order doesn’t become its own job. Use Approve change order.',
  'change order customer differs from the job': 'Set this change order’s customer to the job’s customer first.',
  'say who approved the change order': 'Say who approved the change order.',
}
export const JOBBER_REFUSALS: Record<string, string> = {
  'that Jobber job already has an LVE job': 'That Jobber job already has an LVE job. Pick another, or none.',
  'that Jobber job belongs to another customer': 'That Jobber job is another customer’s. Pick another, or none.',
}
// The dialog closes on it: reopening reads the project's number again and shows it.
export const PROJECT_NUMBER_TAKEN = 'this project already has a job number'
export const refusal = (error: Error, fallback: string) => REFUSALS[error.message] ?? fallback

// Runs in the editor's save queue (optimisticMutationOptions scopes by JSON of ['estimate-edit', id]),
// so it reads the estimate only after every pending edit has been saved.
export const editScope = (estimateId: string) => ({ id: JSON.stringify(['estimate-edit', estimateId]) })

// Always fetched fresh: a value written to value_cents must match what the database holds now.
export const loadCurrent = (queryClient: QueryClient, estimateId: string) =>
  queryClient.fetchQuery({ queryKey: estimateKey(estimateId), queryFn: () => fetchEstimateData(createClient(), estimateId) })

// What leaving Accepted (status menu or Revise) clears, in words: "the acceptance of 13/11/2026 with Option A".
export function acceptanceText(d: EstimateData) {
  const names = d.sections.filter((s) => d.estimate.accepted_alternate_ids.includes(s.id)).map((s) => s.name)
  return `the acceptance of ${new Date(d.estimate.accepted_at!).toLocaleDateString([], { timeZone: PHOENIX })}${names.length ? ` with ${names.join(', ')}` : ' with no alternates'}`
}

export const refresh = (queryClient: QueryClient, estimateId: string) =>
  Promise.all([
    queryClient.invalidateQueries({ queryKey: ['estimate', estimateId] }),
    queryClient.invalidateQueries({ queryKey: ['estimates'] }),
    queryClient.invalidateQueries({ queryKey: ['jobs'] }),
    queryClient.invalidateQueries({ queryKey: estimateJobKey(estimateId) }),
  ])

// An accepted estimate with a live job cannot leave Accepted (status menu or Revise): says so and answers true.
// The database guard stays the enforcement for a job made after this check. Throws if the job cannot be read.
export async function blockedByJob(estimateId: string): Promise<boolean> {
  if (!(await fetchEstimateJob(createClient(), estimateId))) return false
  toast.error(REFUSALS['estimate has a job'])
  return true
}

// The state behind a Job number box, the same in the Accept dialog and the Create job banner. The suggestion is only
// a read, made again each time the box appears and never kept: no number is held, so cancelling has nothing to undo.
// Plain state, not a useQuery: a query created while this renders would notify the editor, which watches the whole
// query cache (useOptimisticData), in the middle of that render.
const noSuggestion = { data: null as number | null, isError: false }
// Within a project (a phase, or the whole project) whose project already has a number there is no box: `fixed` is that
// number, `project.fixedText(fixed)` replaces the box, and the call sends no number.
// jobberFor: the customer (and site) whose unlinked Jobber jobs `picker` offers. Picking one fixes the number to
// the Jobber job's, shown read-only in `field`; `jobberId` is what the call sends then. onPick runs with each pick.
export function useJobNumber(
  enabled: boolean,
  project: { id: string; fixedText: (n: number) => string } | null = null,
  jobberFor: { customerId: string | null; propertyId?: string | null; onPick?: (job: UnlinkedJobberJob | null) => void } | null = null,
) {
  const [typed, setTyped] = useState<string | null>(null)
  const [taken, setTaken] = useState<string | null>(null)
  const [next, setNext] = useState(noSuggestion)
  const [read, setRead] = useState<{ id: string; number: number | null }>()   // the project's number as read
  const [reads, setReads] = useState(0)   // reset() bumps it so a box that stays on screen reads again
  const customerId = jobberFor?.customerId ?? null
  const [jobs, setJobs] = useState<{ customerId: string; rows: UnlinkedJobberJob[] | null }>()   // null rows: the read failed
  const [picked, setPicked] = useState<{ customerId: string; job: UnlinkedJobberJob }>()
  const projectId = project?.id ?? null
  useEffect(() => {
    if (!enabled) return
    let live = true
    fetchNextJobNumber(createClient()).then(
      (data) => live && setNext({ data, isError: false }),
      () => live && setNext({ data: null, isError: true }),
    )
    // A failed read shows the box: create_job then refuses a number that is not the project's.
    if (projectId) fetchProjectJobNumber(createClient(), projectId).then(
      (number) => live && setRead({ id: projectId, number }),
      () => live && setRead({ id: projectId, number: null }),
    )
    if (customerId) fetchUnlinkedJobberJobs(createClient(), customerId).then(
      (rows) => live && setJobs({ customerId, rows }),
      () => live && setJobs({ customerId, rows: null }),
    )
    return () => {
      live = false
    }
  }, [enabled, projectId, customerId, reads])
  const projectNumber = !projectId ? null : read?.id === projectId ? read.number : undefined   // undefined: still reading
  const fixed = projectNumber ?? null
  const suggestion = next.data
  const number = jobNumberInput(typed, suggestion)
  const loadedJobs = jobs?.customerId === customerId ? jobs.rows : undefined
  const jobberNumbers = (loadedJobs ?? []).map((j) => j.job_number)
  const jobber = fixed === null && picked?.customerId === customerId ? picked.job : null
  const error = number.error ?? taken
  const jobberWarning = number.value !== null && typed !== null && jobberNumbers.includes(number.value) ? jobNumberWarning(number.value, suggestion, jobberNumbers) : null
  const note = error !== null ? null
    : jobberWarning ? jobberWarning
    : typed !== null ? null
    : next.isError ? 'Couldn’t load the next job number. Type one.'
    : suggestion !== null && suggestion > 999999 ? 'No job number is left above J-999999. Type an unused number.'
    : null
  return {
    // null while a typed number is an unlinked Jobber job's: the database always refuses it, so nothing can be sent
    value: projectNumber === undefined || (!fixed && !jobber && jobberWarning) ? null : fixed ?? jobber?.job_number ?? number.value,
    fixed,
    jobberId: jobber?.jobber_id ?? null,
    // The Jobber job box: none for a phase of a project that has its number, or without a customer.
    picker: customerId && projectNumber !== undefined && fixed === null && (
      <JobberJobSelect jobs={loadedJobs ?? undefined} failed={jobs?.customerId === customerId && jobs.rows === null} propertyId={jobberFor?.propertyId}
        value={jobber?.jobber_id ?? null}
        onChange={(job) => {
          setPicked(job ? { customerId, job } : undefined)
          setTaken(null)
          jobberFor?.onPick?.(job)
        }} />
    ),
    field: projectNumber === undefined ? <p className="text-muted-foreground">Loading the project’s job number…</p>
      : fixed !== null ? <p>{project!.fixedText(fixed)}</p>
      : jobber ? (
        <>
          <p>This job will be {jobLabel(jobber.job_number)}, the Jobber job’s number.</p>
          {taken && <span role="alert" className="text-destructive">{taken}</span>}
        </>
      )
      : (
        <>
          <JobNumberField text={number.text} error={error} note={note} onChange={(text) => { setTyped(text); setTaken(null) }} />
          {project && number.value !== null && (
            <p className="text-muted-foreground">This is the project’s number: every phase will be {jobLabel(number.value, 1)}, {jobLabel(number.value, 2)} and so on.</p>
          )}
        </>
      ),
    // The number to send, or null: the box holds none, or the far-above question was answered no. A phase whose
    // project has a number returns that number (the caller sends none).
    confirmed(): number | null {
      if (fixed !== null) return fixed
      if (jobber) return jobber.job_number
      if (number.value === null || jobberWarning) return null
      const w = jobNumberWarning(number.value, suggestion)
      return w && !confirm(`${w} Use it anyway?`) ? null : number.value
    },
    reset() {
      setTyped(null)
      setTaken(null)
      setNext(noSuggestion) // the next opening reads a fresh one
      setRead(undefined)
      setPicked(undefined)
      setJobs(undefined)
      setReads((n) => n + 1)
    },
    // A taken number: the message goes under the box, which shows the fresh suggestion. False for any other error.
    async refused(error: Error, tried: number | null): Promise<boolean> {
      const jobberRefusal = refusalForJobber(error.message, tried, jobber !== null)
      if (jobberRefusal) {
        setTaken(jobberRefusal)
        setReads((n) => n + 1)   // the Jobber jobs may have changed under us: read them again
        return true
      }
      const r = tried === null ? null : await jobNumberRefusal(createClient(), error, tried)
      if (!r) return false
      setTyped(null)
      setNext({ data: r.next, isError: r.next === null })
      setTaken(r.message)
      return true
    },
  }
}

// The refusals about a Jobber job or a typed Jobber number, in words, for under the Job number box; null for any other.
// The three trigger messages are shown as they are (jobs_jobber_number); a taken number with a Jobber job picked means
// an LVE job already holds that number, so that Jobber job can never be linked.
function refusalForJobber(message: string, tried: number | null, picked: boolean): string | null {
  if (message === 'job number is already in use' && picked && tried !== null) {
    return `${jobLabel(tried)} is already used by an LVE job, so this Jobber job can’t be linked. Pick another Jobber job, or none.`
  }
  if (message === 'no such Jobber job' || /^job number (belongs to|does not match) Jobber job #\d+$/.test(message)) return `${message[0].toUpperCase()}${message.slice(1)}.`
  return JOBBER_REFUSALS[message] ?? null
}

// The scope text of the version's proposal, which becomes the job's scope of work: undefined while it is read, null when
// the read failed (that never blocks accepting), '' when there is no proposal. Plain state for the reason given above.
function useProposalScope(versionId: string | null | undefined, enabled: boolean): string | null | undefined {
  const [read, setRead] = useState<{ versionId: string; scope: string | null }>()
  useEffect(() => {
    if (!enabled || !versionId) return
    let live = true
    const done = (scope: string | null) => live && setRead({ versionId, scope })
    createClient().from('proposals').select('scope').eq('version_id', versionId).maybeSingle()
      .then(({ data, error }) => done(error ? null : data?.scope ?? ''), () => done(null))
    return () => {
      live = false
    }
  }, [versionId, enabled])
  return read && read.versionId === versionId ? read.scope : undefined
}

// Estimate text is copied to the job once, where the crew reads it; they must never see a price.
function CrewTextWarnings({ data, alternateIds, scope }: { data: EstimateData; alternateIds: string[]; scope: string | null | undefined }) {
  return (
    <>
      <PriceLikeTexts texts={crewTextWarnings(data, alternateIds, scope ?? '')} />
      {scope === null ? <p>Could not check the scope of work for prices. Read it on the job after accepting.</p>
        : scope?.trim() ? <p>The crew will see the proposal’s scope of work on the job. You can edit it on the job afterwards.</p> : null}
    </>
  )
}
export function PriceLikeTexts({ texts }: { texts: string[] }) {
  if (texts.length === 0) return null
  return (
    <div className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-amber-900">
      <p>The crew will see these names on the job. They look like prices:</p>
      <ul className="list-disc pl-5">
        {texts.map((t) => <li key={t} className="break-words">{t}</li>)}
      </ul>
      <p>Rename them on the estimate first, or accept anyway.</p>
    </div>
  )
}

export function AcceptDialog({ estimateId, open, onClose }: { estimateId: string; open: boolean; onClose: () => void }) {
  const queryClient = useQueryClient()
  const router = useRouter()
  // Reads the cache (with the editor's unsaved edits) and loads it on open. A useQuery here would subscribe
  // during render and make the editor, which watches the same cache entry, update mid-render.
  const data = useOptimisticData<EstimateData, EstimateEdit>(estimateKey(estimateId), ['estimate-edit', estimateId], applyEdit)
  useEffect(() => {
    if (open) loadCurrent(queryClient, estimateId).catch(() => {}) // a failed load is toasted by the query cache
  }, [open, queryClient, estimateId])
  const [picked, setPicked] = useState<string[] | null>(null)   // null: as signed (or none), until a box is changed
  const alternates = useMemo(() => {
    if (!data) return []
    const { sections, settings } = toPricingInput(data)
    const priced = priceEstimate(sections, settings).sections
    return [...data.sections]
      .filter((s) => s.is_alternate)
      .sort((a, b) => a.sort_order - b.sort_order)
      .map((s) => ({ id: s.id, name: s.name, sellCents: priced.find((p) => p.id === s.id)!.sellCents }))
  }, [data])

  // Opens with the alternates the customer chose when they signed this version's proposal, if they did.
  const versionId = data?.estimate.current_version_id ?? ''
  // only a sent (so locked) version can have been signed; the ticks wait for the answer so they never change under you
  const { data: signature, isLoading: signatureLoading } = useQuery({
    queryKey: signatureKey(versionId), queryFn: () => fetchProposalSignature(createClient(), versionId),
    enabled: open && !!versionId && !!data?.version.locked_at,
  })
  const ids = picked ?? signature?.accepted_alternate_ids.filter((id) => alternates.some((a) => a.id === id)) ?? []

  const est = data?.estimate
  const jobNumber = useJobNumber(open, est?.parent_estimate_id ? { id: est.parent_estimate_id, fixedText: (n) => `This phase will be job ${jobLabel(n, est.phase_no)}.` } : null,
    { customerId: est?.customer_id ?? null, propertyId: est?.property_id })
  const scope = useProposalScope(data?.estimate.current_version_id, open)
  const close = () => {
    jobNumber.reset()
    setPicked(null)
    onClose()
  }

  // Accepting and creating the job are one transaction: a refusal (a taken job number included) accepts nothing.
  const accept = useMutation({
    scope: editScope(estimateId),
    // send: false for a phase whose project already has a number (create_job uses the project's).
    mutationFn: async ({ chosen, jobNumber, send, jobberId }: { chosen: string[]; jobNumber: number; send: boolean; jobberId: string | null }) => {
      const db = createClient()
      const p = buildJobPayload(await loadCurrent(queryClient, estimateId), chosen)
      const { data: jobId, error } = await db.rpc('accept_estimate_to_job', {
        p_estimate_id: estimateId, p_alternate_ids: chosen, p_value_cents: p.valueCents,
        p_baseline: p.baseline, p_materials: p.materials, ...(send && { p_job_number: jobNumber }),
        ...(jobberId && { p_jobber_job_id: jobberId }),
      })
      if (error) throw error
      // The RPC returns only the id; the number is read back for the message.
      const job = await fetchEstimateJob(db, estimateId).catch(() => null)
      if (job) queryClient.setQueryData(estimateJobKey(estimateId), job) // so the editor never shows "no job" in between
      const name = job ? `Job ${jobLabel(job.job_number, job.phase_no)}` : 'Job'
      toast.success(`Accepted. ${name} created.`, { action: { label: 'Open job', onClick: () => router.push(`/jobs/${jobId}`) } })
      // The database locked whatever it held, which is not what was priced here if another office user's edit
      // landed in between; it does no pricing, so that is found by reading again. A failed re-read is ignored.
      const fresh = await loadCurrent(queryClient, estimateId).catch(() => null)
      if (fresh && !samePayload(p, buildJobPayload(fresh, chosen))) {
        toast.error(
          `This estimate was changed by someone else while you accepted it. ${name} was created from the earlier numbers. Cancel the job, revise the estimate and accept it again.`,
          { duration: Infinity },
        )
      }
    },
    onSuccess: () => {
      close()
    },
    onError: async (error, variables) => {
      if (error.message === PROJECT_NUMBER_TAKEN) {
        toast.error(refusal(error, ''))
        return close()
      }
      // A taken number keeps the dialog open with the ticks: pressing Mark accepted again is a clean second try.
      if (!(await jobNumber.refused(error, variables.jobNumber))) toast.error(refusal(error, 'Couldn’t mark the estimate accepted'))
    },
    onSettled: () => refresh(queryClient, estimateId),
  })
  function markAccepted() {
    const n = jobNumber.confirmed()
    if (n !== null) accept.mutate({ chosen: ids, jobNumber: n, send: jobNumber.fixed === null, jobberId: jobNumber.jobberId })
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && close()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Mark accepted</DialogTitle>
        </DialogHeader>
        {!data || signatureLoading ? (
          <p className="text-sm text-muted-foreground">Loading…</p>
        ) : (
          <div className="flex flex-col gap-2 text-sm">
            {signature && <p>Signed by customer {signature.signer_name}: their choices are ticked.</p>}
            {alternates.length === 0 && <p className="text-muted-foreground">This estimate has no alternates.</p>}
            {alternates.map((a) => (
              <label key={a.id} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={ids.includes(a.id)}
                  onChange={(e) => setPicked(e.target.checked ? [...ids, a.id] : ids.filter((x) => x !== a.id))}
                />
                <span>{a.name}</span>
                <span className="ml-auto tabular-nums">{formatCents(a.sellCents)}</span>
              </label>
            ))}
            <p className="mt-2 flex border-t pt-2">
              Accepted value (before tax)
              <b className="ml-auto tabular-nums">{formatCents(acceptedValueCents(data, ids))}</b>
            </p>
            {jobNumber.picker}
            {jobNumber.field}
            <p className="text-muted-foreground">Accepting locks this version and creates the job.</p>
            <CrewTextWarnings data={data} alternateIds={ids} scope={scope} />
            <EstimateCheckWarnings data={data} />
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={close}>Cancel</Button>
          <Button disabled={!data || signatureLoading || accept.isPending || jobNumber.value === null} onClick={markAccepted}>Mark accepted</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// An accepted estimate with no live job (accepted before jobs existed, or its job was cancelled): make the job now.
// `data` is the current, locked version, so nothing can change between pricing and creating.
export function CreateJobBanner({ estimateId, data }: { estimateId: string; data: EstimateData }) {
  const queryClient = useQueryClient()
  const router = useRouter()
  const est = data.estimate
  const jobNumber = useJobNumber(true, est.parent_estimate_id ? { id: est.parent_estimate_id, fixedText: (n) => `This phase will be job ${jobLabel(n, est.phase_no)}.` } : null,
    { customerId: est.customer_id, propertyId: est.property_id })
  const scope = useProposalScope(data.estimate.current_version_id, true)
  const create = useMutation({
    mutationFn: async ({ typedNumber, send, jobberId }: { typedNumber: number; send: boolean; jobberId: string | null }) => {
      const db = createClient()
      const d = await loadCurrent(queryClient, estimateId)
      const p = buildJobPayload(d, d.estimate.accepted_alternate_ids)
      const { data: jobId, error } = await db.rpc('create_job', {
        p_estimate_id: estimateId, p_baseline: p.baseline, p_materials: p.materials, ...(send && { p_job_number: typedNumber }),
        ...(jobberId && { p_jobber_job_id: jobberId }),
      })
      if (error) throw error
      const job = await fetchEstimateJob(db, estimateId).catch(() => null)
      toast.success(
        !job ? 'Job created.'
          : job.job_number === typedNumber ? `Job ${jobLabel(job.job_number, job.phase_no)} created.`
          // create_job found a live job (another office user, or an earlier click), returned it and ignored the number.
          : `This estimate already has job ${jobLabel(job.job_number, job.phase_no)}. The number you typed, ${jobLabel(typedNumber)}, was not used.`,
        { action: { label: 'Open job', onClick: () => router.push(`/jobs/${jobId}`) } },
      )
    },
    onSuccess: () => {
      jobNumber.reset()
      return refresh(queryClient, estimateId)
    },
    onError: async (error, { typedNumber }) => {
      if (error.message === PROJECT_NUMBER_TAKEN) {
        toast.error(refusal(error, ''))
        return jobNumber.reset()   // reads the project's number again
      }
      if (!(await jobNumber.refused(error, typedNumber))) toast.error(refusal(error, 'Couldn’t create the job'))
    },
  })
  function createJob() {
    const n = jobNumber.confirmed()
    if (n !== null) create.mutate({ typedNumber: n, send: jobNumber.fixed === null, jobberId: jobNumber.jobberId })
  }
  return (
    <div role="status" className="flex flex-col gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
      <p>This estimate is accepted but has no job.</p>
      {jobNumber.picker}
      <div className="flex flex-wrap items-start gap-3">
        {jobNumber.field}
        <Button size="sm" className="mt-6" disabled={create.isPending || jobNumber.value === null} onClick={createJob}>Create job</Button>
      </div>
      <CrewTextWarnings data={data} alternateIds={data.estimate.accepted_alternate_ids} scope={scope} />
    </div>
  )
}

export function StatusMenu({
  estimate,
  acceptOpen,
  onAcceptOpenChange,
}: {
  estimate: Pick<EstimateRow, 'id' | 'status'> & { change_order_job_id?: string | null }   // a change order's Accepted is Approve
  acceptOpen?: boolean
  onAcceptOpenChange?: (open: boolean) => void
}) {
  const queryClient = useQueryClient()
  const [localAccepting, setLocalAccepting] = useState(false)
  const accepting = acceptOpen ?? localAccepting
  const setAccepting = (open: boolean) => {
    setLocalAccepting(open)
    onAcceptOpenChange?.(open)
  }
  const change = useMutation({
    scope: editScope(estimate.id),
    mutationFn: async ({ to, confirmed }: { to: Status; confirmed: boolean }) => {
      // Rulings R15/R16: any non-accepted status clears the acceptance and values the estimate with no alternates,
      // whatever status the screen showed; the version stays locked.
      const value_cents = acceptedValueCents(await loadCurrent(queryClient, estimate.id), [])
      let q = createClient().from('estimates')
        .update({ status: to, accepted_at: null, accepted_alternate_ids: [], value_cents }).eq('id', estimate.id)
      // Not confirmed: refuse an acceptance that landed after the check (ruling R17).
      if (!confirmed) q = q.neq('status', 'accepted')
      const { data, error } = await q.select('id')
      if (error) throw error
      if (!data.length) throw new Error(confirmed ? 'estimate not found' : 'estimate changed')
    },
    onError: (error) => toast.error(refusal(error, 'Couldn’t change the status')),
    // Awaited, so the chosen status stays on screen until the refetch replaces it.
    onSettled: () => refresh(queryClient, estimate.id),
  })
  // Optimistic: show the status being saved until the refetch lands.
  const shown = change.isPending ? change.variables.to : estimate.status

  // Leaving Accepted clears the acceptance, so it asks first, decided on freshly loaded data (ruling R17).
  const [confirmLeave, setConfirmLeave] = useState<{ to: Status; fresh: EstimateData } | null>(null)
  const [checking, setChecking] = useState(false)
  async function pick(to: Status) {
    if (to === 'accepted') return setAccepting(true)
    setChecking(true)
    let fresh: EstimateData
    try {
      fresh = await fetchEstimateData(createClient(), estimate.id)
      if (fresh.estimate.status === 'accepted' && (await blockedByJob(estimate.id))) return
    } catch {
      return toast.error('Couldn’t load the estimate')
    } finally {
      setChecking(false)
    }
    if (fresh.estimate.status === 'accepted') setConfirmLeave({ to, fresh })
    else change.mutate({ to, confirmed: false })
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger disabled={checking} render={<Button variant="outline" size="sm" className="capitalize" aria-label="Status" />}>
          {shown}
        </DropdownMenuTrigger>
        <DropdownMenuContent className="w-36">
          {STATUSES.map((s) => (
            <DropdownMenuItem
              key={s}
              className="capitalize"
              disabled={s === shown}
              onClick={() => pick(s)}
            >
              {s}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      {estimate.change_order_job_id
        ? <ApproveChangeOrderDialog estimateId={estimate.id} open={accepting} onClose={() => setAccepting(false)} />
        : <AcceptDialog estimateId={estimate.id} open={accepting} onClose={() => setAccepting(false)} />}
      <Dialog open={confirmLeave !== null} onOpenChange={(o) => !o && setConfirmLeave(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Move an accepted estimate to <span className="capitalize">{confirmLeave?.to}</span>?</DialogTitle>
          </DialogHeader>
          {confirmLeave && (
            <p className="text-sm">
              This clears {acceptanceText(confirmLeave.fresh)}. Version {confirmLeave.fresh.version.version_no} stays locked as it is.
            </p>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmLeave(null)}>Cancel</Button>
            <Button
              disabled={change.isPending}
              onClick={() => {
                change.mutate({ to: confirmLeave!.to, confirmed: true })
                setConfirmLeave(null)
              }}
            >
              Clear acceptance and move to <span className="capitalize">{confirmLeave?.to}</span>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
