'use client'

// The leads' roadblocks (office and supervisors): problems on site and material requests in one list. No price: neither
// row has one. Supervisors resolve problems; a request's status is set by whoever can Answer material requests (the office
// by default; a supervisor only when given it).
import { useQuery } from '@tanstack/react-query'
import { cn } from 'cn'
import { Check, Package, TriangleAlert } from 'lucide-react'
import Link from 'next/link'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useState } from 'react'
import { SourceActions } from '@/components/guide/field-queue'
import { Thumb } from '@/components/job/field-log'
import { RequestStatusControl, REQUESTS_HINT, useRequests, type OnStatus } from '@/components/job/material-requests'
import { LoadError } from '@/components/load-error'
import { usePerm } from '@/components/perms'
import { ResolveDialog } from '@/components/roadblock/resolve-dialog'
import { Button } from '@/components/ui/button'
import { MonoId, ROW_EDGE, StatusChip } from '@/components/ui/status-chip'
import { CARD_BODY, CARD_ROWS, EmptyState, StudioCard } from '@/components/ui/studio-page'
import type { PinTone } from '@/lib/plans'
import { jobLabel } from '@/lib/job-common'
import { fetchAllRequests, requestsKey } from '@/lib/material-requests'
import { allRoadblocksKey, fetchAllRoadblocks, filterRoadblocks, parseRoadblockFilter, roadblockTone, unifiedRows, type RoadblockFilter, type RoadblockRow } from '@/lib/roadblocks'
import { createClient } from '@/lib/supabase/client'

// The row's .ico, in its status colour.
const ICO: Record<PinTone, string> = {
  todo: 'bg-status-todo-50 text-status-todo-ink', scheduled: 'bg-status-scheduled-50 text-status-scheduled-ink', prog: 'bg-status-prog-50 text-status-prog-ink',
  block: 'bg-status-block-50 text-status-block-ink', review: 'bg-status-review-50 text-status-review-ink', done: 'bg-status-done-50 text-status-done-ink',
  photo: 'bg-status-photo-50 text-status-photo-ink', navy: 'bg-navy-50 text-navy',
}
const when = (at: string) => new Date(at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })

export function RoadblockList({ rows, canResolve, canSetRequestStatus, showJob, jobHref, onStatus, phone }: {
  rows: RoadblockRow[]; canResolve: boolean; canSetRequestStatus: boolean; showJob: boolean
  jobHref: (jobId: string) => string; onStatus: OnStatus; phone?: boolean
}) {
  const [resolving, setResolving] = useState<{ id: string; reason: string } | null>(null)
  return (
    <>
      {/* Hairline rows in their card (the mockup's "Today's problems" row). The job link stays in an li > p and Resolve a
          direct li child: e2e reads that shape. On a grid, so the extra lines and actions line up under the title. */}
      <ul aria-label="Roadblocks" className={CARD_ROWS}>
        {rows.map((r) => {
          const tone = roadblockTone(r)
          const touch = phone ? 'min-h-11' : 'max-lg:min-h-11! pointer-coarse:min-h-11!'
          return (
            <li key={`${r.kind}-${r.id}`} className={cn(ROW_EDGE[tone], 'grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-3 gap-y-1 py-[11px] pr-4 pl-[18px] sm:grid-cols-[auto_minmax(0,1fr)_auto]')}>
              <span aria-hidden className={cn('row-span-2 grid size-[30px] place-items-center rounded-lg [&>svg]:size-4', ICO[tone])}>
                {r.kind === 'problem' ? <TriangleAlert /> : <Package />}
              </span>
              <p className="font-semibold break-words whitespace-pre-wrap text-ink">{r.what}</p>
              <span className="col-start-2 row-start-3 flex flex-wrap items-center gap-2 text-ink-muted sm:col-start-3 sm:row-start-1 sm:justify-end">
                {r.kind === 'problem'
                  ? <StatusChip tone={tone} className="max-sm:text-base" icon={r.open ? <TriangleAlert aria-hidden /> : <Check aria-hidden />}>{r.open ? 'Open' : 'Resolved'}</StatusChip>
                  : <span className="font-medium text-ink2">Material</span>}
                <span className="whitespace-nowrap">{when(r.createdAt)}</span>
              </span>
              <p className="col-start-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-ink-muted">
                {showJob && (
                  <Link href={jobHref(r.jobId)} className={`flex items-center rounded-md hover:opacity-80 ${touch}`}>
                    <MonoId className="max-sm:text-base">{jobLabel(r.jobNumber, r.jobPhase)}</MonoId>
                  </Link>
                )}
                {r.kind === 'problem' && <span>Problem</span>}
                {r.taskTitle && <span className="break-words">· Blocks: {r.taskTitle}</span>}
                <span>· {r.who}</span>
              </p>
              {r.request?.note && <p className="col-start-2 break-words whitespace-pre-wrap text-ink-muted sm:col-span-2">{r.request.note}</p>}
              {r.kind === 'problem' && !r.open && <p className="col-start-2 break-words sm:col-span-2">Resolved by {r.roadblock!.resolved_by_name}: {r.roadblock!.resolution_note}</p>}
              {r.request?.status === 'declined' && <p className="col-start-2 break-words sm:col-span-2">Declined: {r.request.status_note}</p>}
              {!!r.roadblock?.photos.length && (
                <ul className="col-start-2 flex flex-wrap gap-2 sm:col-span-2">{r.roadblock.photos.map((p) => <li key={p.id}><Thumb photo={p} /></li>)}</ul>
              )}
              {r.kind === 'problem' && !r.open && canResolve && <div className="col-start-2 sm:col-span-2"><SourceActions kind="roadblock" id={r.id} phone={phone} /></div>}
              {r.kind === 'problem' && r.open && canResolve && (
                <Button variant="outline" className={`col-start-2 justify-self-start max-sm:w-full ${phone ? 'h-11 px-4 text-base' : touch}`} onClick={() => setResolving({ id: r.id, reason: r.what })}>Resolve</Button>
              )}
              {r.request && <div className="col-start-2 justify-self-start sm:col-span-2"><RequestStatusControl r={r.request} onStatus={onStatus} readOnly={!canSetRequestStatus} /></div>}
            </li>
          )
        })}
      </ul>
      {resolving && <ResolveDialog roadblock={resolving} onClose={() => setResolving(null)} />}
    </>
  )
}

// The list with its filters (in the URL, as parseRoadblockFilter reads them). With `jobId` it is that job's list.
// It reads the URL, so a page that can be prerendered must wrap it in <Suspense>.
export function Roadblocks({ jobId, jobHref, phone }: { jobId?: string; office: boolean; jobHref: (jobId: string) => string; phone?: boolean }) {
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const load = useQuery({ queryKey: allRoadblocksKey, queryFn: () => fetchAllRoadblocks(createClient()), refetchInterval: 15_000 })
  const requests = useRequests(requestsKey, () => fetchAllRequests(createClient()))
  const answers = usePerm('purchasing.requests')
  const filter = { ...parseRoadblockFilter(new URLSearchParams(searchParams.toString())), ...(jobId && { jobId }) }
  // Rewrites only the filter's parts of the query string; the rest (the job page's ?tab=) stays.
  const go = (f: RoadblockFilter) => {
    const q = new URLSearchParams(searchParams.toString())
    for (const [k, v] of [['kind', f.kind !== 'all' && f.kind], ['status', f.status !== 'open' && f.status], ['job', !jobId && f.jobId]] as const) {
      if (v) q.set(k, v); else q.delete(k)
    }
    router.replace(q.size ? `${pathname}?${q}` : pathname, { scroll: false })
  }
  const rows = load.data && requests.rows && unifiedRows(load.data, requests.rows)
  const jobs = [...new Map((rows ?? []).map((r) => [r.jobId, r])).entries()].sort((a, b) => b[1].jobNumber - a[1].jobNumber || (a[1].jobPhase ?? 0) - (b[1].jobPhase ?? 0))
  const shown = rows && filterRoadblocks(rows, filter)
  const select = `rounded-lg border border-line bg-surface px-2 ${phone ? 'h-11 text-base' : 'h-[34px] text-sm max-lg:h-11 max-sm:text-base pointer-coarse:h-11'}`
  const failed = load.isError ? load : requests.load.isError ? requests.load : null

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <label className="flex items-center gap-2">Show
          <select className={select} value={filter.kind} onChange={(e) => go({ ...filter, kind: e.target.value as RoadblockFilter['kind'] })}>
            <option value="all">Everything</option><option value="problem">Problems</option><option value="material">Material</option>
          </select>
        </label>
        <label className="flex items-center gap-2">Status
          <select className={select} value={filter.status} onChange={(e) => go({ ...filter, status: e.target.value as RoadblockFilter['status'] })}>
            <option value="open">Open</option><option value="all">All</option>
          </select>
        </label>
        {!jobId && (
          <label className="flex min-w-0 items-center gap-2">Job
            <select className={`${select} min-w-0`} value={filter.jobId ?? ''} onChange={(e) => go({ ...filter, jobId: e.target.value || null })}>
              <option value="">All jobs</option>
              {jobs.map(([id, r]) => <option key={id} value={id}>{jobLabel(r.jobNumber, r.jobPhase)}</option>)}
            </select>
          </label>
        )}
      </div>
      <p className={`text-ink-muted ${phone ? '' : 'text-xs max-sm:text-base'}`}>{answers ? REQUESTS_HINT : 'A resolution note is visible to the crew.'}</p>
      <StudioCard title="Problems and material" count={shown?.filter((r) => r.open).length}>
        {!shown ? <div className={CARD_BODY}>{failed ? <LoadError phone={phone} what="the roadblocks" onRetry={() => failed.refetch()} /> : <p className="text-ink-muted">Loading…</p>}</div>
          : shown.length === 0 ? <EmptyState>{filter.status === 'open' ? 'No open roadblocks.' : 'No roadblocks match.'}</EmptyState>
          : <RoadblockList rows={shown} canResolve canSetRequestStatus={answers} showJob={!jobId} jobHref={jobHref} onStatus={requests.onStatus} phone={phone} />}
      </StudioCard>
    </div>
  )
}
