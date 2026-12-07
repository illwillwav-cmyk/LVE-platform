'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { use, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { CustomerPicker } from '@/components/customer-picker'
import { refusal, StatusMenu } from '@/components/estimate/accept-dialog'
import { coLabel } from '@/lib/change-orders'
import { LoadError } from '@/components/load-error'
import { PlaceFilterSelect } from '@/components/place-filter'
import { useShowMore } from '@/components/show-more'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { jobLabel } from '@/lib/job-common'
import { formatBp, formatCents } from '@/lib/money'
import { ageDays, countable, pipelineRows, pipelineTotals, type EstimateStatus } from '@/lib/pipeline'
import { fetchAll } from '@/lib/paging'
import { phaseLabel, projectTotals } from '@/lib/project'
import { matchesPlace, parsePlaceFilter, placeFilterParams, type PlaceFilter } from '@/lib/place-filter'
import { deleteProblem } from '@/lib/rfi'
import { createClient } from '@/lib/supabase/client'

const STATUSES: EstimateStatus[] = ['draft', 'sent', 'viewed', 'accepted', 'declined', 'expired']

// Estimates and templates in one list, filtered in the browser (see the shortcut note in lib/paging.ts).
const estimatesQuery = {
  queryKey: ['estimates'],
  queryFn: () => {
    const db = createClient()
    return fetchAll((from, to) =>
      db.from('estimates')
        .select('*, customers(name, company_name), profiles!estimates_estimator_id_fkey(full_name), jobs!jobs_estimate_id_fkey(id, job_number, phase_no, status), co_job:jobs!estimates_change_order_job_fkey(job_number, phase_no)')
        .order('created_at', { ascending: false })
        .order('id')
        .range(from, to))
  },
}
type Row = NonNullable<ReturnType<typeof useEstimates>['data']>[number]
const useEstimates = () => useQuery(estimatesQuery)

type Who = { customerId: string | null; propertyId: string | null }

function NewEstimateDialog({ open, onClose, templates, templateId, initialWho = { customerId: null, propertyId: null } }: {
  open: boolean; onClose: () => void; templates: Row[]; templateId: string; initialWho?: Who
}) {
  const router = useRouter()
  const [title, setTitle] = useState('')
  const [source, setSource] = useState(templateId)
  const [who, setWho] = useState<Who>(initialWho)
  const create = useMutation({
    mutationFn: async () => {
      const { data, error } = await createClient().rpc('create_estimate', {
        p_title: title.trim(),
        p_customer_id: who.customerId!,
        ...(who.propertyId ? { p_property_id: who.propertyId } : {}),
        ...(source ? { p_source_estimate_id: source } : {}),
      })
      if (error) throw error
      return data
    },
    onSuccess: (id) => router.push(`/estimates/${id}`),
    onError: () => toast.error('Couldn’t create the estimate'),
  })
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New estimate</DialogTitle>
        </DialogHeader>
        <Input aria-label="Title" placeholder="Title" value={title} onChange={(e) => setTitle(e.target.value)} />
        <label className="flex items-center gap-2 text-sm">
          Start from template
          <select aria-label="Start from template" className="h-8 min-w-0 flex-1 rounded-md border bg-background px-2" value={source} onChange={(e) => setSource(e.target.value)}>
            <option value="">None (blank estimate)</option>
            {templates.map((t) => (
              <option key={t.id} value={t.id}>{t.title}</option>
            ))}
          </select>
        </label>
        <CustomerPicker value={who} onChange={setWho} />
        <DialogFooter>
          <Button disabled={!title.trim() || !who.customerId || create.isPending} onClick={() => create.mutate()}>
            Create
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// A project is a main estimate with no lines: a title and a customer, then its phases are added on its page.
function NewProjectDialog({ onClose }: { onClose: () => void }) {
  const router = useRouter()
  const [title, setTitle] = useState('')
  const [who, setWho] = useState<Who>({ customerId: null, propertyId: null })
  const create = useMutation({
    mutationFn: async () => {
      const { data, error } = await createClient().rpc('create_project', {
        p_title: title.trim(), p_customer_id: who.customerId!, ...(who.propertyId ? { p_property_id: who.propertyId } : {}),
      })
      if (error) throw error
      return data
    },
    onSuccess: (id) => router.push(`/estimates/${id}`),
    onError: (e) => toast.error(refusal(e, 'Couldn’t create the project')),
  })
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New project</DialogTitle>
        </DialogHeader>
        <Input aria-label="Title" placeholder="Title" value={title} onChange={(e) => setTitle(e.target.value)} />
        <CustomerPicker value={who} onChange={setWho} />
        <DialogFooter>
          <Button disabled={!title.trim() || !who.customerId || create.isPending} onClick={() => create.mutate()}>
            Create
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

const customerName = (r: Row) => r.customers?.company_name || r.customers?.name || ''
const liveJob = (r: Row) => r.jobs.find((j) => j.status !== 'cancelled')

export default function EstimatesPage({ searchParams }: { searchParams: Promise<{ new?: string; customer?: string; site?: string }> }) {
  const query = use(searchParams)
  const router = useRouter()
  const queryClient = useQueryClient()
  const load = useEstimates()
  const [dialog, setDialog] = useState<{ templateId: string } | null>(null)
  const [newProject, setNewProject] = useState(false)
  const [status, setStatus] = useState<EstimateStatus | null>(null)
  const [estimator, setEstimator] = useState('')
  const [search, setSearch] = useState('')
  const now = new Date()
  const place = parsePlaceFilter(new URLSearchParams(query as Record<string, string>))
  // Rewrites ?customer=&site= and keeps every other key.
  const setPlace = (f: PlaceFilter) => {
    const rest = new URLSearchParams(query as Record<string, string>)
    rest.delete('customer')
    rest.delete('site')
    const qs = [rest.toString(), placeFilterParams(f)].filter(Boolean).join('&')
    router.replace(qs ? `/estimates?${qs}` : '/estimates', { scroll: false })
  }

  const all = load.data
  const templates = useMemo(() => (all ?? []).filter((r) => r.is_template), [all])
  const estimates = useMemo(() => (all ?? []).filter((r) => !r.is_template), [all])
  const estimators = useMemo(() => {
    const m = new Map<string, string>()
    estimates.forEach((r) => m.set(r.estimator_id, r.profiles?.full_name || 'Unnamed user'))
    return [...m]
  }, [estimates])

  // Chips count the rows matching the other filters, so the status filter itself never zeroes the other chips.
  const q = search.trim().toLowerCase()
  const text = (r: Row) => !q || [`e-${r.estimate_number}`, r.title, r.customers?.name, r.customers?.company_name].some((s) => s?.toLowerCase().includes(q))
  const matchesOther = (r: Row) => (!estimator || r.estimator_id === estimator) && matchesPlace(r, place)
  // Tiles, chips and the count see phases and stand-alone estimates; a project row is only a heading.
  const others = countable(pipelineRows(estimates, { text, rest: matchesOther }).map((p) => p.row))
  const listed = pipelineRows(estimates, { text, rest: (r) => matchesOther(r) && (!status || r.status === status) })
  // A project row and its phases count as one row for "Show more".
  const listedGroups = listed.reduce<typeof listed[]>((acc, item) => {
    if (item.depth === 0 || acc.length === 0) acc.push([item])
    else acc[acc.length - 1].push(item)
    return acc
  }, [])
  const { shown: shownGroups, more } = useShowMore(
    listedGroups,
    `${search}\0${status ?? ''}\0${estimator}\0${placeFilterParams(place)}`,
  )
  const shownListed = shownGroups.flat()
  const counted = countable(listed.map((p) => p.row))
  const totals = pipelineTotals(counted.map((r) => ({ status: r.status, valueCents: r.value_cents })))
  const chipCounts = pipelineTotals(others.map((r) => ({ status: r.status, valueCents: r.value_cents }))).byStatus
  // Every phase of a project (not only those listed): "1 of 3 accepted" and the project's job number.
  const phasesOf = (projectId: string) => estimates.filter((e) => e.parent_estimate_id === projectId)
  const projectJob = (projectId: string) => phasesOf(projectId).flatMap((p) => p.jobs)[0]

  const deleteTemplate = useMutation({
    mutationFn: async (id: string) => {
      const { data, error } = await createClient().from('estimates').delete().eq('id', id).select('id')
      if (error) throw error
      if (!data.length) throw new Error('Not deleted')
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['estimates'] }),
    onError: (e) => toast.error(deleteProblem(e) ?? 'Couldn’t delete the template'),
  })

  const tiles = [
    ['Open value', formatCents(totals.openValueCents)],
    ['Won value', formatCents(totals.wonValueCents)],
    ['Win rate', formatBp(totals.winRateBp)],
    ['Count', String(counted.length)],
  ]

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-3">
        <h1 className="text-xl font-semibold">Estimates</h1>
        <Button className="ml-auto" variant="outline" onClick={() => setNewProject(true)}>
          New project
        </Button>
        <Button onClick={() => setDialog({ templateId: '' })}>
          New estimate
        </Button>
      </div>
      {newProject && <NewProjectDialog onClose={() => setNewProject(false)} />}
      {dialog && <NewEstimateDialog key={dialog.templateId} open onClose={() => setDialog(null)} templates={templates} templateId={dialog.templateId} />}
      {/* ?new=1&customer=&site= (from a site page) opens the dialog with that customer and site chosen; closing it drops `new`. */}
      {!dialog && query.new === '1' && (
        <NewEstimateDialog open templates={templates} templateId=""
          initialWho={{ customerId: query.customer ?? null, propertyId: query.site ?? null }}
          onClose={() => {
            const rest = new URLSearchParams(query as Record<string, string>)
            rest.delete('new')
            router.replace(rest.size ? `/estimates?${rest}` : '/estimates', { scroll: false })
          }} />
      )}
      {load.isError && <LoadError what="the estimates" onRetry={() => load.refetch()} />}
      {all && (
        <Tabs defaultValue="pipeline">
          <TabsList>
            <TabsTrigger value="pipeline">Pipeline</TabsTrigger>
            <TabsTrigger value="templates">Templates</TabsTrigger>
          </TabsList>
          <TabsContent value="pipeline" className="flex flex-col gap-3">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {tiles.map(([label, value]) => (
                <div key={label} className="min-w-0 rounded-md border p-3">
                  <div className="text-xs text-muted-foreground">{label}</div>
                  <div className="truncate text-lg font-semibold tabular-nums" data-testid={`tile-${label}`}>{value}</div>
                </div>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant={status === null ? 'default' : 'outline'} onClick={() => setStatus(null)}>
                All {others.length}
              </Button>
              {STATUSES.map((s) => (
                <Button key={s} size="sm" className="capitalize" variant={status === s ? 'default' : 'outline'} onClick={() => setStatus(status === s ? null : s)}>
                  {s} {chipCounts[s].count}
                </Button>
              ))}
              <select aria-label="Estimator" className="h-8 rounded-md border bg-background px-2 text-sm" value={estimator} onChange={(e) => setEstimator(e.target.value)}>
                <option value="">All estimators</option>
                {estimators.map(([id, name]) => (
                  <option key={id} value={id}>{name}</option>
                ))}
              </select>
              <PlaceFilterSelect value={place} onChange={setPlace} />
              <Input aria-label="Search" placeholder="Search number, title, customer" className="h-8 w-full sm:w-64" value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
            {/* One table. From tablet width up it is a table; on a phone each row is drawn as a card, by CSS alone. */}
            <table className="w-full text-sm max-sm:block sm:[&_td]:px-1.5 sm:[&_th]:px-1.5">
              <thead className="max-sm:hidden">
                <tr className="border-b text-left text-muted-foreground">
                  <th className="py-1">Number</th><th>Title</th><th>Customer</th><th className="text-right">Value</th>
                  <th className="pl-4">Estimator</th><th>Status</th><th>Job</th><th>Bid due</th><th className="text-right">Age</th>
                </tr>
              </thead>
              <tbody className="max-sm:flex max-sm:flex-col max-sm:gap-2">
                {shownListed.map(({ row: r, depth, valueCents }) => (
                  <tr key={r.id} className={`border-b max-sm:grid max-sm:grid-cols-2 max-sm:items-center max-sm:gap-x-3 max-sm:gap-y-1 max-sm:rounded-md max-sm:border max-sm:p-3 ${depth ? 'max-sm:ml-4' : ''}`}>
                    <td className="py-1 font-mono">
                      <Link className={`underline max-sm:inline-block max-sm:py-2 ${depth ? 'sm:ml-4' : ''}`} href={`/estimates/${r.id}`}>{depth ? phaseLabel({ phase_no: r.phase_no!, estimate_number: r.estimate_number }) : `E-${r.estimate_number}`}</Link>
                    </td>
                    <td className="break-words max-sm:order-1 max-sm:col-span-2 max-sm:font-medium">{r.title}{r.is_project && <Badge variant="outline" className="ml-2">Project</Badge>}
                      {r.co_job && <Badge variant="outline" className="ml-2">{coLabel(r.change_order_no!)} · {jobLabel(r.co_job.job_number, r.co_job.phase_no)}</Badge>}</td>
                    <td className="break-words max-sm:order-2 max-sm:col-span-2">{r.customer_id && <Link className="underline" href={`/customers/${r.customer_id}`}>{customerName(r)}</Link>}</td>
                    <td className="text-right tabular-nums max-sm:font-semibold">{formatCents(valueCents)}</td>
                    <td className="pl-4 max-sm:order-4 max-sm:pl-0 max-sm:text-muted-foreground">{r.profiles?.full_name}</td>
                    <td className="max-sm:order-3 max-sm:col-span-2">
                      {r.is_project ? (() => { const t = projectTotals(phasesOf(r.id)); return `${t.accepted} of ${t.total} accepted` })() : <StatusMenu estimate={r} />}
                    </td>
                    <td className="font-mono max-sm:order-3 max-sm:col-span-2 max-sm:empty:hidden">
                      {r.is_project ? projectJob(r.id) && jobLabel(projectJob(r.id).job_number)
                        : liveJob(r) && <Link className="underline max-sm:inline-block max-sm:py-2" href={`/jobs/${liveJob(r)!.id}`}>{jobLabel(liveJob(r)!.job_number, liveJob(r)!.phase_no)}</Link>}
                    </td>
                    <td className="tabular-nums max-sm:order-5 max-sm:text-right max-sm:text-muted-foreground max-sm:before:content-['Bid_due_'] max-sm:empty:hidden">{r.bid_due_date ?? ''}</td>
                    <td className="text-right tabular-nums max-sm:order-6 max-sm:col-span-2 max-sm:text-left max-sm:text-muted-foreground max-sm:after:content-['_old']">{ageDays(r.created_at, now)}d</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {listed.length === 0 && <p className="text-sm text-muted-foreground">No estimates match.</p>}
            {more}
          </TabsContent>
          <TabsContent value="templates">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-muted-foreground"><th className="py-1">Name</th><th>Created</th><th /></tr>
              </thead>
              <tbody>
                {templates.map((t) => (
                  <tr key={t.id} className="border-b">
                    <td className="py-1 break-words"><Link className="underline" href={`/estimates/${t.id}`}>{t.title}</Link></td>
                    <td className="px-2 tabular-nums">{new Date(t.created_at).toLocaleDateString('en-US')}</td>
                    <td className="flex flex-wrap justify-end gap-2 py-1">
                      <Button size="sm" onClick={() => setDialog({ templateId: t.id })}>New estimate from this</Button>
                      <Button size="sm" variant="outline" disabled={deleteTemplate.isPending}
                        onClick={() => confirm(`Delete the template “${t.title}”?`) && deleteTemplate.mutate(t.id)}>
                        Delete
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {templates.length === 0 && <p className="text-sm text-muted-foreground">No templates yet. Use More, Save as template, on an estimate.</p>}
          </TabsContent>
        </Tabs>
      )}
    </div>
  )
}
