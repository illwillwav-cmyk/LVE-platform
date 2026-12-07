'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { toast } from 'sonner'
import { CustomerPicker } from '@/components/customer-picker'
import { sendProjectProposal } from '@/app/(app)/actions'
import { refusal } from '@/components/estimate/accept-dialog'
import { ProposalForm } from '@/components/estimate/proposal-form'
import { FlowBar } from '@/components/flow-bar'
import { LoadError } from '@/components/load-error'
import { AcceptProjectDialog } from '@/components/project/accept-project-dialog'
import { AddPhaseDialog } from '@/components/project/add-phase-dialog'
import { ProjectJobs } from '@/components/project/project-jobs'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import type { Database } from '@/lib/database.types'
import { estimateKey, fetchEstimateData, toPricingInput } from '@/lib/estimate-data'
import { estimateFlow } from '@/lib/flow'
import { jobLabel } from '@/lib/job-common'
import { formatCents } from '@/lib/money'
import { priceEstimate } from '@/lib/pricing'
import { fetchProject, isOpen, phaseLabel, phasesNotInLink, PROJECT_GONE, projectKey, projectTotals, type ProjectData } from '@/lib/project'
import { buildProjectProposalSnapshot, fetchProposalParts } from '@/lib/proposal'
import { createClient } from '@/lib/supabase/client'

type Patch = Pick<Database['public']['Tables']['estimates']['Update'], 'title' | 'customer_id' | 'property_id'>
const address = (p: { street1: string; street2: string; city: string }) => [p.street1, p.street2, p.city].filter(Boolean).join(', ')
const TABS = ['phases', 'jobs', 'proposal'] as const
const blurOnEnter = (e: React.KeyboardEvent<HTMLInputElement>) => e.key === 'Enter' && e.currentTarget.blur()

const phaseList = (ns: number[]) => {
  const xs = ns.map((n) => `Phase ${n}`)
  return xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`
}

// The Proposal tab: one link for the whole project, each open phase priced as a group (lib/proposal.ts).
function ProjectProposal({ id, data }: { id: string; data: ProjectData }) {
  const queryClient = useQueryClient()
  const own = useQuery({ queryKey: estimateKey(id), queryFn: () => fetchEstimateData(createClient(), id) })
  const open = data.phases.filter((p) => isOpen(p.status))
  // Every open phase loaded fresh, with its part numbers (cheap, and the preview then matches what Lock and download sends).
  const phases = useQuery({
    queryKey: ['project-phases', id, open.map((p) => p.id).join()],
    queryFn: () => Promise.all(open.map(async (p) => {
      const db = createClient()
      const d = await fetchEstimateData(db, p.id)
      const { sections, settings } = toPricingInput(d)
      return { data: d, totals: priceEstimate(sections, settings), parts: await fetchProposalParts(db, d.version.id) }
    })),
  })
  const revise = useMutation({
    mutationFn: async (oldVersionId: string) => {
      const { error } = await createClient().rpc('revise_estimate', { p_estimate_id: id })
      if (error) throw error
      return oldVersionId
    },
    onSuccess: async (oldVersionId) => {
      toast.success('The old link now shows as replaced. Change the wording if needed and create a new link.')
      await Promise.all([projectKey(id), ['estimate', id], ['proposal', oldVersionId], ['estimates']].map((queryKey) => queryClient.invalidateQueries({ queryKey })))
    },
    onError: (e) => toast.error(refusal(e, 'Couldn’t revise the project')),
  })

  if (!own.data) return own.isError ? <LoadError what="the project" onRetry={() => own.refetch()} /> : <p className="text-sm text-muted-foreground">Loading…</p>
  const locked = !!own.data.version.locked_at
  const left = data.phases.filter((p) => !isOpen(p.status))
  const drift = phasesNotInLink(data.sentPhaseNos, data.phases)
  return (
    <div className="flex flex-col gap-3">
      {locked ? (
        <div className="flex flex-col gap-2 text-sm">
          {drift.length > 0 && <p className="text-destructive">{phaseList(drift)} {drift.length > 1 ? 'are' : 'is'} not in the link the customer has. Revise to send a new one.</p>}
          <Button variant="outline" className="self-start" disabled={revise.isPending} onClick={() => revise.mutate(own.data.version.id)}>Revise</Button>
        </div>
      ) : (
        <div className="flex flex-col gap-1 text-sm">
          {open.length === 0 ? <p>Add a phase before sending a proposal.</p>
            : <p>This proposal covers {phaseList(open.map((p) => p.phase_no))}. Creating the link locks {open.length > 1 ? 'those phases' : 'that phase'}.</p>}
          {left.map((p) => <p key={p.id} className="text-muted-foreground">Phase {p.phase_no} is left out: it is {p.status}.</p>)}
        </div>
      )}
      <ProposalForm
        data={own.data}
        preview={(wording, company, today) => (phases.data?.length ? buildProjectProposalSnapshot(own.data, phases.data, wording, company, today) : null)}
        send={(opts) => sendProjectProposal(id, opts)}
        onSent={() => {
          for (const queryKey of [projectKey(id), ['estimates'], ...open.map((p) => ['estimate', p.id])]) queryClient.invalidateQueries({ queryKey })
        }}
      />
    </div>
  )
}

// The project page: the main estimate holds no lines, only its phases.
export function ProjectView({ id, tab }: { id: string; tab?: string }) {
  const router = useRouter()
  const queryClient = useQueryClient()
  const key = projectKey(id)
  const load = useQuery({ queryKey: key, queryFn: () => fetchProject(createClient(), id), retry: (n, e) => e.message !== PROJECT_GONE && n < 3 })
  const [adding, setAdding] = useState(false)
  const [picking, setPicking] = useState(false)
  const [accepting, setAccepting] = useState(false)

  // Shows at once; a failed save is undone by re-reading the project.
  const save = useMutation({
    mutationFn: async (patch: Patch) => {
      const { data, error } = await createClient().from('estimates').update(patch).eq('id', id).select('id')
      if (error) throw error
      if (!data.length) throw new Error('Not saved')
    },
    onMutate: (patch) => queryClient.setQueryData<ProjectData>(key, (d) => d && { ...d, project: { ...d.project, ...patch } }),
    onError: (e) => toast.error(refusal(e, 'Couldn’t save — your change was undone')),
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: key })
      queryClient.invalidateQueries({ queryKey: ['estimates'] })
    },
  })

  // The walk this project was made from, if any (the "From job walk" link on an estimate).
  const walk = useQuery({
    queryKey: ['estimate-walk', id],
    queryFn: async () => {
      const { data, error } = await createClient().from('job_walks').select('id').eq('converted_estimate_id', id).maybeSingle()
      if (error) throw error
      return data
    },
  })

  if (!load.data) return load.isError ? <LoadError what="the project" onRetry={() => load.refetch()} /> : <p className="text-sm text-muted-foreground">Loading…</p>
  const { project, phases, jobNumber, sentPhaseNos } = load.data
  const totals = projectTotals(phases)
  const current = TABS.find((t) => t === tab) ?? 'phases'
  const firstJob = phases.find((p) => p.job)?.job ?? null
  // A project stays Sent after its phases are accepted (accept_project_to_jobs never moves it), so the bar reads the
  // phases: none left open and one accepted means the project has been accepted.
  const decided = !phases.some((p) => isOpen(p.status)) && phases.some((p) => p.status === 'accepted')
  const flow = estimateFlow(
    {
      id: project.id,
      status: decided ? 'accepted' : project.status,
      is_template: project.is_template,
      parent_estimate_id: project.parent_estimate_id,
      estimate_number: project.estimate_number,
      jobber_quote_url: project.jobber_quote_url,
    },
    walk.data ?? null,
    firstJob ? { id: firstJob.id, job_number: firstJob.job_number, phase_no: firstJob.phase_no } : null,
  )

  return (
    <div className="flex flex-col gap-3">
      {flow && (
        <FlowBar
          flow={flow}
          onAction={(action) => {
            if (action === 'send' || action === 'follow_up') router.replace(`/estimates/${id}?tab=proposal`, { scroll: false })
            else if (action === 'accept') setAccepting(true)
          }}
        />
      )}
      <header className="flex flex-wrap items-center gap-3">
        <span className="font-mono text-sm text-muted-foreground">E-{project.estimate_number}</span>
        <Badge variant="outline">Project</Badge>
        {jobNumber !== null && <span className="font-mono text-sm">Job {jobLabel(jobNumber)}</span>}
        <Input
          key={project.title}
          aria-label="Title"
          className="h-9 w-full text-lg font-semibold sm:w-80"
          defaultValue={project.title}
          onKeyDown={blurOnEnter}
          onBlur={(e) => e.target.value !== project.title && save.mutate({ title: e.target.value })}
        />
        <Button variant="outline" size="sm" className="max-w-full min-w-0 shrink" onClick={() => setPicking(true)}>
          <span className="truncate">{project.customer?.company_name || project.customer?.name || 'Choose customer'}</span>
          {project.property && <span className="shrink-100 truncate text-muted-foreground">{address(project.property)}</span>}
        </Button>
        <span className="flex gap-3 text-sm">
          <Link className="underline" href={`/customers/${project.customer_id}`}>Customer</Link>
          {project.property_id && <Link className="underline" href={`/sites/${project.property_id}`}>Site</Link>}
        </span>
      </header>

      <Tabs value={current} onValueChange={(v) => router.replace(`/estimates/${id}?tab=${v}`, { scroll: false })}>
        <TabsList>
          <TabsTrigger value="phases">Phases</TabsTrigger>
          <TabsTrigger value="jobs">Jobs</TabsTrigger>
          <TabsTrigger value="proposal">Proposal</TabsTrigger>
        </TabsList>
      </Tabs>

      {current === 'jobs' ? <ProjectJobs projectId={id} /> : current === 'proposal' ? <ProjectProposal id={id} data={load.data} /> : (
        <>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => setAdding(true)}>Add phase</Button>
          <Button variant="outline" disabled={!phases.some((p) => isOpen(p.status))} onClick={() => setAccepting(true)}>Accept project</Button>
        </div>

        {phases.length === 0 ? (
          <p className="text-sm text-muted-foreground">No phases yet. Add the first phase; each phase is its own estimate.</p>
        ) : (
          <table className="w-full text-sm max-sm:block">
            <thead className="max-sm:hidden">
              <tr className="border-b text-left text-muted-foreground">
                <th className="py-1">Phase</th><th>Title</th><th>Status</th><th className="text-right">Value</th><th className="pl-4">Job</th>
              </tr>
            </thead>
            <tbody className="max-sm:flex max-sm:flex-col max-sm:gap-2">
              {phases.map((p) => (
                <tr key={p.id} className="border-b max-sm:grid max-sm:grid-cols-2 max-sm:gap-x-3 max-sm:gap-y-1 max-sm:rounded-md max-sm:border max-sm:p-3">
                  <td className="py-1 font-mono">{phaseLabel(p)}</td>
                  <td className="break-words max-sm:col-span-2"><Link className="underline max-sm:inline-block max-sm:py-2" href={`/estimates/${p.id}`}>{p.title}</Link></td>
                  <td className="capitalize">{p.status}</td>
                  <td className="text-right tabular-nums">{formatCents(p.value_cents)}</td>
                  <td className="pl-4 font-mono max-sm:pl-0 max-sm:empty:hidden">
                    {p.job && <Link className="underline" href={`/jobs/${p.job.id}`}>{jobLabel(p.job.job_number, p.job.phase_no)}</Link>}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot className="max-sm:block">
              <tr className="font-medium max-sm:flex max-sm:flex-wrap max-sm:gap-x-4">
                <td className="py-1" colSpan={3}>Project value <span className="tabular-nums">{formatCents(totals.valueCents)}</span></td>
                <td className="text-right tabular-nums" colSpan={2}>Won {formatCents(totals.wonCents)} · Open {formatCents(totals.openCents)}</td>
              </tr>
            </tfoot>
          </table>
        )}
        </>
      )}

      <AcceptProjectDialog projectId={id} open={accepting} onClose={() => setAccepting(false)} notInLink={phasesNotInLink(sentPhaseNos, phases)} />
      {adding && <AddPhaseDialog projectId={id} onClose={() => setAdding(false)} />}
      <Dialog open={picking} onOpenChange={setPicking}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Customer and site</DialogTitle>
          </DialogHeader>
          <CustomerPicker
            value={{ customerId: project.customer_id, propertyId: project.property_id }}
            onChange={(v) => save.mutate({ customer_id: v.customerId, property_id: v.propertyId })}
          />
          <DialogFooter>
            <Button onClick={() => setPicking(false)}>Done</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
