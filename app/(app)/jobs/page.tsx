'use client'

import { useQuery } from '@tanstack/react-query'
import { Camera, Clock, OctagonAlert, TriangleAlert } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { use, useMemo, useState } from 'react'
import { LoadError } from '@/components/load-error'
import { JobPreview, JobStatusChip, visitDay } from '@/components/job/job-preview'
import { NewJobButton } from '@/components/job/new-job-dialog'
import { PlaceFilterSelect } from '@/components/place-filter'
import { Segmented } from '@/components/plans/pin-list'
import { useShowMore } from '@/components/show-more'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { MonoId, StatusChip, STATUS_EDGE } from '@/components/ui/status-chip'
import { CARD, CARD_COUNT, CARD_HEAD, PageHead, StudioPage, TOUCH } from '@/components/ui/studio-page'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { jobLabel, profilesQuery } from '@/lib/job-common'
import { SYSTEM_ICON, SYSTEM_LABEL, SYSTEMS, type System } from '@/lib/job-overview'
import { JOB_STATUSES, jobsQuery, jobStatusTone, type JobListRow, type JobStatus } from '@/lib/jobs'
import { atRisk, boardRows, fetchJobsBoard, jobsBoardKey, type BoardRow } from '@/lib/jobs-board'
import { formatCentsShort } from '@/lib/dashboard'
import { matchesPlace, parsePlaceFilter, placeFilterParams, type PlaceFilter } from '@/lib/place-filter'
import type { PinTone } from '@/lib/plans'
import { fetchOpenRoadblockCount, openRoadblockCountKey } from '@/lib/roadblocks'
import { matchesAll } from '@/lib/search'
import { createClient } from '@/lib/supabase/client'

const ROW_LINK = `inline-flex items-center ${TOUCH}`
const statusWord = (s: JobStatus) => JOB_STATUSES.find((x) => x.id === s)?.label ?? s
// The row's colour: its health while active, else its status.
const edgeTone = (j: JobListRow, b: BoardRow | undefined): PinTone => (j.status === 'active' && b?.health ? b.health.tone : jobStatusTone(j.status))

type Chip = System | 'risk' | null

export default function JobsPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const query = use(searchParams)
  const router = useRouter()
  const place = parsePlaceFilter(new URLSearchParams(query))
  // Rewrites ?customer=&site= and keeps every other key.
  const setPlace = (f: PlaceFilter) => {
    const rest = new URLSearchParams(query)
    rest.delete('customer')
    rest.delete('site')
    const qs = [rest.toString(), placeFilterParams(f)].filter(Boolean).join('&')
    router.replace(qs ? `/jobs?${qs}` : '/jobs', { scroll: false })
  }
  const load = useQuery(jobsQuery)
  // Progress, visits, problems and health: a second read, so the rows paint first.
  const board = useQuery({ queryKey: jobsBoardKey, queryFn: () => fetchJobsBoard(createClient(), new Date()), refetchInterval: 60_000 })
  const { data: profiles } = useQuery(profilesQuery)
  const byJob = useMemo(() => (board.data && profiles ? boardRows(board.data, profiles) : undefined), [board.data, profiles])
  const [status, setStatus] = useState<JobStatus | 'all'>('active')
  const [q, setQ] = useState('')
  const [chip, setChip] = useState<Chip>(null)
  const [view, setView] = useState<'table' | 'board'>('table')
  // The row shown in the preview (desktop only); the list's own data, never a fetch.
  const [picked, setPicked] = useState<string | null>(null)
  // Open problems from the field, and material nobody has delivered or declined yet.
  const { data: open } = useQuery({ queryKey: openRoadblockCountKey, queryFn: () => fetchOpenRoadblockCount(createClient()), refetchInterval: 15_000 })
  const base = load.data?.filter((j) => (status === 'all' || j.status === status) && matchesPlace(j, place)
    && matchesAll([jobLabel(j.job_number, j.phase_no), String(j.job_number), j.title, j.customer_name], q))
  const has = (j: JobListRow, c: Chip) => c === null || (c === 'risk' ? atRisk(byJob?.get(j.id)) : !!byJob?.get(j.id)?.systems.has(c))
  const rows = base?.filter((j) => has(j, chip))
  const { shown, more } = useShowMore(rows ?? [], `${q}\0${status}\0${placeFilterParams(place)}\0${chip}`)
  const preview = shown.find((j) => j.id === picked) ?? shown[0]
  const now = new Date()
  const chips: { id: Chip; label: string; n: number }[] = base ? [
    { id: null, label: 'All systems', n: base.length },
    ...SYSTEMS.map((s) => ({ id: s, label: SYSTEM_LABEL[s], n: base.filter((j) => has(j, s)).length })).filter((c) => c.n > 0),
    { id: 'risk', label: 'At risk', n: base.filter((j) => has(j, 'risk')).length },
  ] : []

  return (
    <StudioPage>
      <PageHead
        eyebrow={rows ? `Active work · ${rows.length} of ${load.data!.length} jobs` : ' '}
        title="Jobs"
        actions={
          <>
            <span className="contents [&>button]:max-lg:min-h-11! [&>button]:pointer-coarse:min-h-11!"><NewJobButton customerId={place.customerId} propertyId={place.siteId} /></span>
            {/* Job walks left the nav (Dec 9): it is reached from here, Home and the schedule */}
            <Button variant="outline" size="sm" className={TOUCH} nativeButton={false} render={<Link href="/walks" />}><Camera aria-hidden />Job walks</Button>
            <Button variant="outline" size="sm" className={TOUCH} nativeButton={false} render={<Link href="/time" />}><Clock aria-hidden />Time</Button>
            <Button variant="outline" size="sm" className={TOUCH} nativeButton={false} render={<Link href="/roadblocks" />}>
              <OctagonAlert aria-hidden />From the field
              {!!open && <Badge aria-label={`${open} open`}>{open}</Badge>}
            </Button>
            <Segmented label="View" value={view} onChange={setView} className="[&>button]:pointer-coarse:min-h-11"
              options={[{ id: 'table', label: 'Table' }, { id: 'board', label: 'Board' }]} />
          </>
        }
      />
      <div className="flex flex-wrap items-center gap-2 [&_select]:bg-surface [&_select]:max-lg:min-h-11! [&_select]:pointer-coarse:min-h-11! [&>button]:max-lg:min-h-11!">
        <Tabs value={status} onValueChange={(v) => setStatus(v as typeof status)}>
          <TabsList className="max-lg:h-auto!">
            {JOB_STATUSES.map((s) => <TabsTrigger key={s.id} value={s.id} className="px-2.5 max-lg:min-h-11!">{s.label}</TabsTrigger>)}
            <TabsTrigger value="all" className="px-2.5 max-lg:min-h-11!">All</TabsTrigger>
          </TabsList>
        </Tabs>
        {/* A phone keeps the chips on one line that scrolls inside itself, never the page. */}
        <div role="group" aria-label="Filter by system" className="flex gap-1.5 max-sm:-mx-3 max-sm:w-[calc(100%+1.5rem)] max-sm:overflow-x-auto max-sm:px-3">
          {chips.map((c) => {
            const Icon = c.id && c.id !== 'risk' ? SYSTEM_ICON[c.id] : null
            return (
              <button key={c.label} type="button" aria-pressed={chip === c.id} disabled={c.id === 'risk' && c.n === 0} onClick={() => setChip(c.id)}
                className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-line bg-surface px-3 text-[13px] font-medium whitespace-nowrap text-ink2 hover:bg-sunken disabled:opacity-50 aria-pressed:border-navy aria-pressed:bg-navy aria-pressed:text-white max-sm:text-base ${TOUCH}`}>
                {Icon && <Icon aria-hidden className="size-3.5" />}
                {c.id === 'risk' && <TriangleAlert aria-hidden className="size-3.5" />}
                {c.label}<span className="tabular-nums opacity-70">{c.n}</span>
              </button>
            )
          })}
        </div>
        <PlaceFilterSelect value={place} onChange={setPlace} />
        <Input type="search" aria-label="Search jobs" placeholder="Search…" className="h-9 w-full bg-surface max-lg:h-11 pointer-coarse:h-11 sm:w-64" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {load.isError && <LoadError what="the jobs" onRetry={() => load.refetch()} />}
      {board.isError && <LoadError what="progress" onRetry={() => board.refetch()} />}
      {rows && (load.data!.length === 0 ? (
        <p className={`${CARD} text-sm text-ink-muted`}>No jobs yet. A job is created when an estimate is accepted, or with New job.</p>
      ) : (
        <div className="gap-4 lg:grid lg:grid-cols-[minmax(0,1fr)_320px]">
          <div className="min-w-0">
            {view === 'table' ? (
              // One table. From 640 px it is a table in its card (scrolling inside it if it must); on a phone each row is
              // drawn as its own card, by CSS alone.
              <div className="sm:overflow-x-auto sm:rounded-xl sm:border sm:border-line sm:bg-surface sm:shadow-card">
                <table className="w-full text-sm max-sm:block sm:[&_td]:px-3 sm:[&_td]:py-2.5 sm:[&_td]:align-top sm:[&_th]:px-3">
                  <thead className="max-sm:hidden">
                    <tr className="border-b border-line text-left text-xs whitespace-nowrap text-ink-muted">
                      <th className="py-2.5 font-medium">Job</th><th className="font-medium">Phase · PM</th><th className="font-medium">Complete</th>
                      <th className="font-medium">Next visit</th><th className="font-medium">Health</th>
                    </tr>
                  </thead>
                  <tbody className="max-sm:flex max-sm:flex-col max-sm:gap-2">
                    {shown.map((j) => {
                      const b = j.status === 'active' ? byJob?.get(j.id) : undefined
                      const loading = j.status === 'active' && !byJob
                      const dash = <span className="text-ink-muted">—</span>
                      return (
                        <tr key={j.id} onClick={() => setPicked(j.id)} onFocus={() => setPicked(j.id)} data-picked={j.id === preview?.id ? '' : undefined}
                          className={`border-b border-line last:border-b-0 sm:hover:bg-sunken lg:data-picked:bg-navy-50 lg:data-picked:shadow-[inset_3px_0_0_var(--color-navy)] max-sm:flex max-sm:flex-col max-sm:gap-1.5 max-sm:rounded-xl max-sm:border max-sm:border-l-[3px] max-sm:bg-surface max-sm:p-3 max-sm:text-base max-sm:shadow-card ${STATUS_EDGE[edgeTone(j, b)]}`}>
                          <td className="min-w-0 sm:max-w-80">
                            <span title={j.title} className="flex min-w-0 items-center gap-2 font-semibold text-ink">
                              <span className="min-w-0 sm:truncate max-sm:line-clamp-2">{j.title}</span>
                              {j.kind === 'service' && <Badge variant="outline">Service</Badge>}
                            </span>
                            <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-ink-muted max-sm:text-base">
                              <Link className={`${ROW_LINK} rounded-md hover:opacity-80`} href={`/jobs/${j.id}`}><MonoId>{jobLabel(j.job_number, j.phase_no)}</MonoId></Link>
                              {!!b?.valueCents && <span className="tabular-nums">{formatCentsShort(b.valueCents)}</span>}
                              {b && b.systems.size > 0 && (
                                <span className="flex items-center gap-1">
                                  {[...b.systems].map((s) => { const Icon = SYSTEM_ICON[s]; return <Icon key={s} role="img" aria-label={SYSTEM_LABEL[s]} className="size-4" /> })}
                                </span>
                              )}
                            </span>
                          </td>
                          <td className="text-ink2 max-sm:text-ink-muted">
                            <span className="sm:block">{b?.phase ?? statusWord(j.status)}</span>
                            <span className="text-xs text-ink-muted max-sm:text-base max-sm:before:content-['_·_'] sm:block">{j.pm?.full_name ?? 'No PM'}</span>
                          </td>
                          <td className="whitespace-nowrap">
                            {b?.pct != null ? (
                              <span className="flex items-center gap-2">
                                <span className="h-1.5 w-15 overflow-hidden rounded-full bg-sunken max-sm:flex-1"><i className="block h-full bg-navy" style={{ width: `${Math.round(b.pct * 100)}%` }} /></span>
                                <span className="tabular-nums">{Math.round(b.pct * 100)}%</span>
                              </span>
                            ) : dash}
                          </td>
                          <td className="text-ink2">
                            {j.status !== 'active' || loading ? <span className="max-sm:hidden">{dash}</span> : b?.nextVisit ? (
                              <>
                                <span className="max-sm:before:content-['Next:_'] sm:block">{visitDay(b.nextVisit.at, now)}</span>
                                <span className="text-xs text-ink-muted max-sm:text-base max-sm:before:content-['_·_'] sm:block">{b.nextVisit.crew.join(', ') || 'No crew'}</span>
                              </>
                            ) : <span className="text-ink-muted">None booked</span>}
                          </td>
                          <td>
                            <span className="flex flex-wrap items-start gap-1 sm:flex-col">
                              {j.status !== 'active' ? <JobStatusChip status={j.status} />
                                : b?.health ? <StatusChip tone={b.health.tone}>{b.health.label}</StatusChip>
                                : loading ? dash : <StatusChip tone="todo">No budget</StatusChip>}
                              {!!b?.problems && (
                                <StatusChip tone="block" icon={<TriangleAlert aria-hidden />}>{b.problems} problem{b.problems === 1 ? '' : 's'}</StatusChip>
                              )}
                            </span>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
                {rows.length === 0 && <p className="px-3 py-3 text-sm text-ink-muted">No jobs match.</p>}
              </div>
            ) : (
              <Board rows={shown} byJob={byJob} onPick={setPicked} />
            )}
          </div>
          {preview && <div className="max-lg:hidden"><JobPreview job={preview} board={preview.status === 'active' ? byJob?.get(preview.id) : undefined} now={now} /></div>}
        </div>
      ))}
      {more}
    </StudioPage>
  )
}

// The same rows as status columns of health-edge cards; one column below 1024 px.
function Board({ rows, byJob, onPick }: { rows: JobListRow[]; byJob: Map<string, BoardRow> | undefined; onPick: (id: string) => void }) {
  const columns = JOB_STATUSES.map((s) => ({ ...s, jobs: rows.filter((j) => j.status === s.id) })).filter((c) => c.jobs.length > 0)
  if (columns.length === 0) return <p className={`${CARD} text-sm text-ink-muted`}>No jobs match.</p>
  return (
    <div className="grid gap-4 lg:grid-cols-[repeat(auto-fit,minmax(0,1fr))]">
      {columns.map((c) => (
        <section key={c.id} aria-label={c.label} className="flex min-w-0 flex-col gap-2 rounded-xl bg-sunken p-2">
          <div className="flex items-center gap-2 px-1 pt-1">
            <h2 className={CARD_HEAD}>{c.label}</h2><span className={CARD_COUNT}>{c.jobs.length}</span>
          </div>
          {c.jobs.map((j) => {
            const b = j.status === 'active' ? byJob?.get(j.id) : undefined
            return (
              <Link key={j.id} href={`/jobs/${j.id}`} onFocus={() => onPick(j.id)} onMouseEnter={() => onPick(j.id)}
                className={`flex min-h-11 flex-col gap-1.5 rounded-lg border border-l-[3px] border-line bg-surface p-3 shadow-card hover:bg-sunken/50 ${STATUS_EDGE[edgeTone(j, b)]}`}>
                <span className="flex flex-wrap items-center gap-2">
                  <MonoId>{jobLabel(j.job_number, j.phase_no)}</MonoId>
                  {b?.health ? <StatusChip tone={b.health.tone}>{b.health.label}</StatusChip> : <JobStatusChip status={j.status} />}
                </span>
                <span className="text-sm font-medium break-words text-ink max-sm:text-base">{j.title}</span>
                {b?.pct != null && (
                  <span className="flex items-center gap-2 text-xs max-sm:text-base">
                    <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-sunken"><i className="block h-full bg-navy" style={{ width: `${Math.round(b.pct * 100)}%` }} /></span>
                    <span className="tabular-nums">{Math.round(b.pct * 100)}%</span>
                  </span>
                )}
                <span className="text-xs break-words text-ink-muted max-sm:text-base">{[j.customer_name, j.pm && `PM ${j.pm.full_name}`, `${j.openTasks} open`].filter(Boolean).join(' · ')}</span>
              </Link>
            )
          })}
        </section>
      ))}
    </div>
  )
}
