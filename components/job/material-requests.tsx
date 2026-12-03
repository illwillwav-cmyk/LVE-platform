'use client'

// The office's lists of material requests: one job's (Materials tab) and every job's (/requests).
// A request has no price, and the note written here is read by the tech who asked.
import { useMutation, useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query'
import Link from 'next/link'
import { useState } from 'react'
import { CrewTextWarning } from '@/components/crew-text-warning'
import { Thumb } from '@/components/job/field-log'
import { LoadError } from '@/components/load-error'
import { requestBadge, shortDay } from '@/components/tech/my-requests'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { PHOENIX } from '@/lib/az-clock'
import type { JobFile } from '@/lib/job-files'
import { jobLabel } from '@/lib/job-common'
import { fetchJobRequests, jobRequestsKey, noteForStatus, REQUEST_STATUSES, requestsKey, requestStatusLabel, setRequestStatus,
  type MaterialRequest, type RequestStatus, type RequestWithJob } from '@/lib/material-requests'
import { optimisticMutationOptions, useOptimisticData } from '@/lib/optimistic'
import { roadblocksKey } from '@/lib/roadblocks'
import { createClient } from '@/lib/supabase/client'
import { localToday } from '@/lib/tech'

export const REQUESTS_HINT = 'Visible to the crew: the tech who asked sees the status and any note you write. Never put a price in a note.'

type Row = MaterialRequest & { photos?: JobFile[]; job?: RequestWithJob['job'] }
export type OnStatus = (id: string, status: RequestStatus, note: string) => void
interface StatusEdit { id: string; status: RequestStatus; note: string }

const applyStatus = <R extends MaterialRequest>(rows: R[], e: StatusEdit): R[] =>
  rows.map((r) => (r.id === e.id ? { ...r, status: e.status, status_note: e.note.trim() } : r))

// One list of requests, re-read every 15 s. A status change shows at once and saves in the background; a failed save
// puts the old status back with a toast.
export function useRequests<R extends MaterialRequest>(queryKey: QueryKey, queryFn: () => Promise<R[]>) {
  const queryClient = useQueryClient()
  const mutationKey = ['request-status', ...queryKey]
  const load = useQuery({ queryKey, queryFn, refetchInterval: 15_000 })
  const rows = useOptimisticData<R[], StatusEdit>(queryKey, mutationKey, applyStatus)
  const options = optimisticMutationOptions<R[], StatusEdit>({
    queryClient, queryKey, mutationKey, apply: applyStatus,
    mutationFn: (e) => setRequestStatus(createClient(), e.id, e.status, e.note),
    errorMessage: (_e, error) => `Couldn’t save — ${error.message}. Your change was undone.`,
  })
  const { mutate } = useMutation({
    ...options,
    onSuccess: (...args) => {
      options.onSuccess?.(...args)
      // who changed it and when are stamped by the database; the other lists and the count on Jobs follow too
      void queryClient.invalidateQueries({ queryKey: requestsKey })
      // delivered or declined clears its roadblock, and its task goes back
      void queryClient.invalidateQueries({ queryKey: roadblocksKey })
      void queryClient.invalidateQueries({ queryKey: ['tasks'] })
    },
  })
  const onStatus: OnStatus = (id, status, note) => mutate({ id, status, note })
  return { load, rows, onStatus }
}

const stamp = (at: string) => new Date(at).toLocaleString('en-GB', { timeZone: PHOENIX, day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true })

// The office's status select with its note (a decline asks why), or, readOnly, the status and its note as the tech reads them.
export function RequestStatusControl({ r, onStatus, readOnly }: { r: MaterialRequest; onStatus: OnStatus; readOnly?: boolean }) {
  const [typed, setTyped] = useState<string | null>(null)     // null: the note as saved
  const [reason, setReason] = useState<string | null>(null)   // not null: Declined was picked and waits for its reason
  const note = typed ?? r.status_note
  const dirty = note.trim() !== r.status_note
  const save = (status: RequestStatus, text: string) => { onStatus(r.id, status, text); setTyped(null); setReason(null) }
  if (readOnly) {
    return (
      <div className="flex flex-col gap-1">
        <span className={`self-start rounded-full px-2 ${requestBadge[r.status]}`}>{requestStatusLabel[r.status]}</span>
        {r.status_note && <p className="break-words">{r.status_note}</p>}
      </div>
    )
  }
  return (
    <div className="flex min-w-44 flex-col gap-1">
      <select aria-label="Status" className={`h-8 rounded-md border px-2 text-sm ${requestBadge[r.status]}`} value={reason === null ? r.status : 'declined'}
        onChange={(e) => { const status = e.target.value as RequestStatus
          if (status === 'declined') setReason(''); else save(status, noteForStatus(r, typed)) }}>
        {REQUEST_STATUSES.map((s) => <option key={s} value={s}>{requestStatusLabel[s]}</option>)}
      </select>
      {reason !== null ? (
        <form className="flex flex-wrap gap-1" onSubmit={(e) => { e.preventDefault(); save('declined', reason) }}>
          <Input aria-label="Reason for declining" placeholder="Why? The tech will see it" autoFocus className="basis-full" value={reason} onChange={(e) => setReason(e.target.value)} />
          <Button type="submit" size="sm" disabled={!reason.trim()}>Save</Button>
          <Button type="button" variant="ghost" size="sm" onClick={() => setReason(null)}>Cancel</Button>
        </form>
      ) : (
        <form className="flex gap-1" onSubmit={(e) => { e.preventDefault(); if (dirty) save(r.status, note) }}>
          <Input aria-label="Note for the tech" placeholder="Note (optional)" value={note} onChange={(e) => setTyped(e.target.value)} />
          {dirty && <Button type="submit" size="sm" disabled={r.status === 'declined' && !note.trim()}>Save note</Button>}
        </form>
      )}
      <CrewTextWarning text={reason ?? note} />
      {r.status_changed_at && <p className="text-xs text-muted-foreground">{requestStatusLabel[r.status]} by {r.status_changed_by_name}, {stamp(r.status_changed_at)}</p>}
    </div>
  )
}

function RequestRow({ r, showJob, today, onStatus, readOnly }: { r: Row; showJob: boolean; today: string; onStatus: OnStatus; readOnly?: boolean }) {
  const late = r.needed_by !== null && r.needed_by < today && (r.status === 'requested' || r.status === 'ordered')
  const label = "max-sm:before:mr-1 max-sm:before:text-muted-foreground"

  return (
    <tr className="border-b align-top max-sm:flex max-sm:flex-col max-sm:gap-1 max-sm:rounded-md max-sm:border max-sm:p-3">
      <td className="py-1 whitespace-nowrap tabular-nums text-muted-foreground">{new Date(r.created_at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}</td>
      {showJob && (
        <td>{r.job && <Link className="font-mono underline max-sm:inline-block max-sm:py-2" href={`/jobs/${r.job.id}?tab=materials`} title={r.job.title}>{jobLabel(r.job.job_number, r.job.phase_no)}</Link>}</td>
      )}
      <td className={`break-words ${label} max-sm:before:content-['From']`}>{r.author_name}</td>
      <td className="font-medium break-words">{r.description}</td>
      <td className="whitespace-nowrap tabular-nums">{r.quantity} {r.unit}</td>
      <td className={`whitespace-nowrap max-sm:empty:hidden ${label} max-sm:before:content-['Needed_by'] ${late ? 'font-medium text-destructive' : ''}`}>{r.needed_by && shortDay(r.needed_by)}</td>
      <td className="break-words whitespace-pre-wrap max-sm:empty:hidden">{r.note}</td>
      {!showJob && (
        <td className="max-sm:empty:hidden">
          {!!r.photos?.length && <ul className="flex flex-wrap gap-2">{r.photos.map((p) => <li key={p.id}><Thumb photo={p} /></li>)}</ul>}
        </td>
      )}
      <td className="py-1"><RequestStatusControl r={r} onStatus={onStatus} readOnly={readOnly} /></td>
    </tr>
  )
}

// A table that becomes cards on a phone. `showJob`: the all-jobs list names the job; one job's list shows the photos.
// readOnly: the status is shown, never set (a supervisor; ordering stays with the office).
export function MaterialRequests({ rows, showJob, onStatus, readOnly }: { rows: Row[]; showJob: boolean; onStatus: OnStatus; readOnly?: boolean }) {
  const [today] = useState(localToday)
  return (
    <div className="sm:overflow-x-auto">
      <table className="w-full text-sm max-sm:block sm:[&_td]:px-1.5 sm:[&_th]:px-1.5">
        <thead className="max-sm:hidden">
          <tr className="border-b text-left whitespace-nowrap text-muted-foreground">
            <th className="py-1">When</th>{showJob && <th>Job</th>}<th>Who</th><th>What</th><th>Qty</th><th>Needed by</th><th>Note</th>
            {!showJob && <th>Photo</th>}<th>Status</th>
          </tr>
        </thead>
        <tbody className="max-sm:flex max-sm:flex-col max-sm:gap-2">
          {rows.map((r) => <RequestRow key={r.id} r={r} showJob={showJob} today={today} onStatus={onStatus} readOnly={readOnly} />)}
        </tbody>
      </table>
    </div>
  )
}

// The job's Materials tab: what the crew asked for on this job. Nothing is drawn when nobody has asked.
// readOnly (the field app): the list alone, inside the page's own section, statuses shown and not set.
export function JobRequests({ jobId, readOnly }: { jobId: string; readOnly?: boolean }) {
  const { load, rows, onStatus } = useRequests(jobRequestsKey(jobId), () => fetchJobRequests(createClient(), jobId))
  if (!rows) return load.isError ? <LoadError phone={readOnly} what="the material requests" onRetry={() => load.refetch()} /> : null
  if (readOnly) return rows.length === 0 ? <p className="text-muted-foreground">Nobody has asked for material on this job.</p>
    : <MaterialRequests rows={rows} showJob={false} onStatus={onStatus} readOnly />
  if (rows.length === 0) return null
  return (
    <section className="flex flex-col gap-1">
      <h2 className="font-medium">Requests from the field</h2>
      <p className="text-xs text-muted-foreground">{REQUESTS_HINT}</p>
      <MaterialRequests rows={rows} showJob={false} onStatus={onStatus} />
    </section>
  )
}
