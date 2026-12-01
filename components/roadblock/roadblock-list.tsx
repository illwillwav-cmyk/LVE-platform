'use client'

// The leads' roadblocks (office and supervisors): problems on site and material requests in one list. No price: neither
// row has one. Supervisors resolve problems; only the office sets a request's status.
import { useQuery } from '@tanstack/react-query'
import Link from 'next/link'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useState } from 'react'
import { SourceActions } from '@/components/guide/field-queue'
import { Thumb } from '@/components/job/field-log'
import { RequestStatusControl, REQUESTS_HINT, useRequests, type OnStatus } from '@/components/job/material-requests'
import { LoadError } from '@/components/load-error'
import { ResolveDialog } from '@/components/roadblock/resolve-dialog'
import { Button } from '@/components/ui/button'
import { jobLabel } from '@/lib/job-common'
import { fetchAllRequests, requestsKey } from '@/lib/material-requests'
import { allRoadblocksKey, fetchAllRoadblocks, filterRoadblocks, parseRoadblockFilter, unifiedRows, type RoadblockFilter, type RoadblockRow } from '@/lib/roadblocks'
import { createClient } from '@/lib/supabase/client'

const when = (at: string) => new Date(at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })

export function RoadblockList({ rows, canResolve, canSetRequestStatus, showJob, jobHref, onStatus, phone }: {
  rows: RoadblockRow[]; canResolve: boolean; canSetRequestStatus: boolean; showJob: boolean
  jobHref: (jobId: string) => string; onStatus: OnStatus; phone?: boolean
}) {
  const [resolving, setResolving] = useState<{ id: string; reason: string } | null>(null)
  return (
    <>
      <ul aria-label="Roadblocks" className="flex flex-col gap-2">
        {rows.map((r) => (
          <li key={`${r.kind}-${r.id}`} className="flex flex-col gap-1 rounded-md border p-3">
            <p className="flex flex-wrap items-center gap-x-3 text-muted-foreground">
              <span className="font-medium text-foreground">{r.kind === 'problem' ? 'Problem' : 'Material'}</span>
              {showJob && <Link href={jobHref(r.jobId)} className={`font-mono underline ${phone ? 'flex min-h-11 items-center' : ''}`}>{jobLabel(r.jobNumber, r.jobPhase)}</Link>}
              <span>{r.who}</span>
              <span>{when(r.createdAt)}</span>
              {r.kind === 'problem' && (
                <span className={`rounded-full px-2 ${r.open ? 'bg-red-100 text-red-900' : 'bg-green-100 text-green-900'}`}>{r.open ? 'Open' : 'Resolved'}</span>
              )}
            </p>
            <p className="font-medium break-words whitespace-pre-wrap">{r.what}</p>
            {r.request?.note && <p className="break-words whitespace-pre-wrap text-muted-foreground">{r.request.note}</p>}
            {r.taskTitle && <p className="break-words text-muted-foreground">Blocks: {r.taskTitle}</p>}
            {r.kind === 'problem' && !r.open && <p className="break-words">Resolved by {r.roadblock!.resolved_by_name}: {r.roadblock!.resolution_note}</p>}
            {r.request?.status === 'declined' && <p className="break-words">Declined: {r.request.status_note}</p>}
            {!!r.roadblock?.photos.length && (
              <ul className="flex flex-wrap gap-2">{r.roadblock.photos.map((p) => <li key={p.id}><Thumb photo={p} /></li>)}</ul>
            )}
            {r.kind === 'problem' && !r.open && canResolve && <SourceActions kind="roadblock" id={r.id} phone={phone} />}
            {r.kind === 'problem' && r.open && canResolve && (
              <Button variant="outline" className={`self-start ${phone ? 'h-11 px-4 text-base' : ''}`} onClick={() => setResolving({ id: r.id, reason: r.what })}>Resolve</Button>
            )}
            {r.request && <div className="self-start"><RequestStatusControl r={r.request} onStatus={onStatus} readOnly={!canSetRequestStatus} /></div>}
          </li>
        ))}
      </ul>
      {resolving && <ResolveDialog roadblock={resolving} onClose={() => setResolving(null)} />}
    </>
  )
}

// The list with its filters (in the URL, as parseRoadblockFilter reads them). With `jobId` it is that job's list.
// It reads the URL, so a page that can be prerendered must wrap it in <Suspense>.
export function Roadblocks({ jobId, office, jobHref, phone }: { jobId?: string; office: boolean; jobHref: (jobId: string) => string; phone?: boolean }) {
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const load = useQuery({ queryKey: allRoadblocksKey, queryFn: () => fetchAllRoadblocks(createClient()), refetchInterval: 15_000 })
  const requests = useRequests(requestsKey, () => fetchAllRequests(createClient()))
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
  const select = `rounded-md border bg-background px-2 ${phone ? 'h-11 text-base' : 'h-8 text-sm'}`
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
      <p className={`text-muted-foreground ${phone ? '' : 'text-xs'}`}>{office ? REQUESTS_HINT : 'A resolution note is visible to the crew.'}</p>
      {!shown ? (failed ? <LoadError phone={phone} what="the roadblocks" onRetry={() => failed.refetch()} /> : <p className="text-muted-foreground">Loading…</p>)
        : shown.length === 0 ? <p className="text-muted-foreground">{filter.status === 'open' ? 'No open roadblocks.' : 'No roadblocks match.'}</p>
        : <RoadblockList rows={shown} canResolve canSetRequestStatus={office} showJob={!jobId} jobHref={jobHref} onStatus={requests.onStatus} phone={phone} />}
    </div>
  )
}
