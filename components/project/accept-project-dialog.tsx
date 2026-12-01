'use client'

// Office only: prices every open phase of a project and accepts them all, or none, in one transaction.
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { PriceLikeTexts, PROJECT_NUMBER_TAKEN, refusal, useJobNumber } from '@/components/estimate/accept-dialog'
import { PhaseCheckWarnings } from '@/components/estimate/check-warnings'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { acceptedValueCents, fetchEstimateData, toPricingInput, type EstimateData } from '@/lib/estimate-data'
import { buildJobPayload, PHASES_CHANGED, projectCrewTextWarnings, projectPayloadAsShown, samePayload } from '@/lib/job-baseline'
import { jobLabel } from '@/lib/job-common'
import { estimateJobKey } from '@/lib/jobs'
import { formatCents } from '@/lib/money'
import { priceEstimate } from '@/lib/pricing'
import { fetchProjectJobs, isOpen, phaseLabel, projectJobsKey, projectKey, type PhaseRow } from '@/lib/project'
import { createClient } from '@/lib/supabase/client'

type Db = ReturnType<typeof createClient>
type PhaseMeta = Pick<PhaseRow, 'id' | 'phase_no' | 'title' | 'estimate_number' | 'status'>
// Every phase; the open ones priced, by phase_no; each open phase's proposal scope by estimate id (null: the read failed).
interface Loaded { phases: PhaseMeta[]; open: EstimateData[]; scopes: Record<string, string> | null }

// The scope text of each phase's current proposal, which becomes that phase job's scope of work ('' when there is none).
async function loadScopes(db: Db, open: EstimateData[]): Promise<Record<string, string> | null> {
  const { data, error } = await db.from('proposals').select('version_id, scope')
    .in('version_id', open.map((d) => d.estimate.current_version_id).filter((v) => v !== null))
  if (error) return null
  return Object.fromEntries(open.map((d) => [d.estimate.id, data.find((p) => p.version_id === d.estimate.current_version_id)?.scope ?? '']))
}

// Every phase, and each open one loaded fresh. At most 999 phases: one page.
async function loadPhases(db: Db, projectId: string): Promise<Loaded> {
  const { data, error } = await db.from('estimates').select('id, phase_no, title, estimate_number, status')
    .eq('parent_estimate_id', projectId).order('phase_no')
  if (error) throw error
  const phases = data.map((p) => ({ ...p, phase_no: p.phase_no! }))
  const open = await Promise.all(phases.filter((p) => isOpen(p.status)).map((p) => fetchEstimateData(db, p.id)))
  return { phases, open, scopes: await loadScopes(db, open).catch(() => null) }
}

const alternatesOf = (d: EstimateData) => {
  const { sections, settings } = toPricingInput(d)
  const priced = priceEstimate(sections, settings).sections
  return [...d.sections].filter((s) => s.is_alternate).sort((a, b) => a.sort_order - b.sort_order)
    .map((s) => ({ id: s.id, name: s.name, sellCents: priced.find((p) => p.id === s.id)!.sellCents }))
}
const and = (xs: string[]) => xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`

// notInLink: phases the customer's project link does not show (phasesNotInLink); warned about, never blocked.
export function AcceptProjectDialog({ projectId, open, onClose, notInLink = [] }: { projectId: string; open: boolean; onClose: () => void; notInLink?: number[] }) {
  const queryClient = useQueryClient()
  const router = useRouter()
  const [loaded, setLoaded] = useState<Loaded | 'error'>()
  const [ids, setIds] = useState<Record<string, string[]>>({})   // ticked alternates by phase id
  // Plain state, loaded fresh each time it opens (like the Accept dialog's suggestion).
  useEffect(() => {
    if (!open) return
    let live = true
    loadPhases(createClient(), projectId).then((l) => live && setLoaded(l), () => live && setLoaded('error'))
    return () => {
      live = false
    }
  }, [open, projectId])
  const data = loaded === 'error' ? undefined : loaded
  const phaseNos = data?.open.map((d) => d.estimate.phase_no!) ?? []
  const jobNumber = useJobNumber(open, { id: projectId, fixedText: (n) => `Phases will be jobs ${phaseNos.map((p) => jobLabel(n, p)).join(', ')}.` },
    { customerId: data?.open[0]?.estimate.customer_id ?? null, propertyId: data?.open[0]?.estimate.property_id })
  const close = () => {
    jobNumber.reset()
    setLoaded(undefined)
    setIds({})
    onClose()
  }
  const chosen = (d: EstimateData) => ids[d.estimate.id] ?? []

  const accept = useMutation({
    mutationFn: async ({ jobNumber, send, shown, jobberId }: { jobNumber: number; send: boolean; shown: EstimateData[]; jobberId: string | null }) => {
      const db = createClient()
      const fresh = await loadPhases(db, projectId)
      const sent = fresh.open.map((d) => ({ data: d, alternateIds: chosen(d) }))
      const payload = projectPayloadAsShown(shown.map((d) => ({ data: d, alternateIds: chosen(d) })), sent)
      const { data: jobIds, error } = await db.rpc('accept_project_to_jobs', {
        p_project_id: projectId, p_phases: payload, ...(send && { p_job_number: jobNumber }), ...(jobberId && { p_jobber_job_id: jobberId }),
      })
      if (error) throw error
      const jobs = (await fetchProjectJobs(db, projectId).catch(() => [])).filter((j) => jobIds.includes(j.id))
      toast.success(jobs.length ? `Accepted. ${jobs.length > 1 ? 'Jobs' : 'Job'} ${and(jobs.map((j) => jobLabel(j.job_number, j.phase_no)))} created.` : 'Accepted. Jobs created.',
        { action: { label: 'Open project jobs', onClick: () => router.push(`/estimates/${projectId}?tab=jobs`) } })
      // The database locked whatever each phase held, which is not what was priced here if another office user's edit
      // landed in between; it does no pricing, so each phase is read again. A failed re-read is ignored.
      for (const { data: d, alternateIds } of sent) {
        const again = await fetchEstimateData(db, d.estimate.id).catch(() => null)
        if (again && !samePayload(buildJobPayload(d, alternateIds), buildJobPayload(again, alternateIds))) {
          const job = jobs.find((j) => j.phase_no === d.estimate.phase_no)
          const name = job ? `Job ${jobLabel(job.job_number, job.phase_no)}` : `The job for phase ${d.estimate.phase_no}`
          toast.error(
            `Phase ${d.estimate.phase_no} was changed by someone else while you accepted it. ${name} was created from the earlier numbers. Cancel the job, revise the phase and accept it again.`,
            { duration: Infinity },
          )
        }
      }
    },
    onSuccess: close,
    onError: async (error, variables) => {
      if (error.message === PROJECT_NUMBER_TAKEN) {
        toast.error(refusal(error, ''))
        return close()
      }
      if (error.message === PHASES_CHANGED) { // nothing was accepted; show the phases as they are now
        loadPhases(createClient(), projectId).then(setLoaded, () => setLoaded('error'))
        return toast.error('A phase changed since this opened. Check the phases and prices again, then accept.')
      }
      // A taken number: the message goes under the box, the dialog stays open, nothing was accepted.
      if (!(await jobNumber.refused(error, variables.jobNumber))) toast.error(refusal(error, 'Couldn’t accept the project'))
    },
    onSettled: () => Promise.all([
      ...[['estimates'], ['jobs'], projectKey(projectId), projectJobsKey(projectId)].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
      ...(data?.open ?? []).flatMap((d) => [['estimate', d.estimate.id], estimateJobKey(d.estimate.id)])
        .map((queryKey) => queryClient.invalidateQueries({ queryKey })),
    ]),
  })
  function acceptAll() {
    const n = jobNumber.confirmed()
    if (n !== null && data) accept.mutate({ jobNumber: n, send: jobNumber.fixed === null, shown: data.open, jobberId: jobNumber.jobberId })
  }

  const values = data?.open.map((d) => acceptedValueCents(d, chosen(d))) ?? []
  const left = data?.phases.filter((p) => !isOpen(p.status)) ?? []
  const warnings = projectCrewTextWarnings(data?.open.map((d) => ({ data: d, alternateIds: chosen(d), scope: data.scopes?.[d.estimate.id] ?? '' })) ?? [])
  const count = data?.open.length ?? 0

  return (
    <Dialog open={open} onOpenChange={(o) => !o && close()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Accept project</DialogTitle>
        </DialogHeader>
        {loaded === 'error' ? <p className="text-sm text-destructive">Couldn’t load the phases. Close this and try again.</p>
          : !data ? <p className="text-sm text-muted-foreground">Loading…</p>
          : (
            <div className="flex flex-col gap-2 text-sm">
              {count === 0 && <p>Every phase is already accepted, declined or expired.</p>}
              {data.open.map((d, i) => (
                <div key={d.estimate.id} className="flex flex-col gap-1 border-b pb-2">
                  <p className="flex gap-2">
                    <span className="font-mono">{phaseLabel({ phase_no: d.estimate.phase_no!, estimate_number: d.estimate.estimate_number })}</span>
                    <span className="min-w-0 break-words">{d.estimate.title}</span>
                    <b className="ml-auto tabular-nums">{formatCents(values[i])}</b>
                  </p>
                  {notInLink.includes(d.estimate.phase_no!) && (
                    <p className="text-destructive">Added after the proposal link was sent: the customer has not seen this phase.</p>
                  )}
                  {alternatesOf(d).map((a) => (
                    <label key={a.id} className="flex items-center gap-2 pl-4">
                      <input
                        type="checkbox"
                        checked={chosen(d).includes(a.id)}
                        onChange={(e) => setIds((cur) => ({ ...cur, [d.estimate.id]: e.target.checked ? [...chosen(d), a.id] : chosen(d).filter((x) => x !== a.id) }))}
                      />
                      <span>{a.name}</span>
                      <span className="ml-auto tabular-nums">{formatCents(a.sellCents)}</span>
                    </label>
                  ))}
                </div>
              ))}
              <p className="flex">
                Project total (before tax)
                <b className="ml-auto tabular-nums">{formatCents(values.reduce((a, b) => a + b, 0))}</b>
              </p>
              {count > 0 && jobNumber.picker}
              {count > 0 && jobNumber.field}
              <PriceLikeTexts texts={warnings} />
              {data.open.map((d) => <PhaseCheckWarnings key={d.estimate.id} data={d} heading={`Phase ${d.estimate.phase_no}`} />)}
              {count > 0 && (data.scopes === null ? <p>Could not check the scopes of work for prices. Read them on the jobs after accepting.</p>
                : data.open.some((d) => data.scopes![d.estimate.id].trim()) && <p>The crew will see each phase proposal’s scope of work on its job. You can edit it on the job afterwards.</p>)}
              {left.length > 0 && <p className="text-muted-foreground">Not included: {left.map((p) => `Phase ${p.phase_no} (${p.status})`).join(', ')}.</p>}
              <p className="text-muted-foreground">Accepting locks every phase listed and creates a job for each.</p>
            </div>
          )}
        <DialogFooter>
          <Button variant="outline" onClick={close}>Cancel</Button>
          <Button disabled={!data || count === 0 || accept.isPending || jobNumber.value === null} onClick={acceptAll}>
            Accept {count} {count === 1 ? 'phase' : 'phases'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
