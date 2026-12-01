'use client'

import { useQuery } from '@tanstack/react-query'
import { Thumb } from '@/components/job/field-log'
import { LoadError } from '@/components/load-error'
import { fetchMyRequests, myRequestsKey, requestStatusLabel, type RequestStatus } from '@/lib/material-requests'
import { createClient } from '@/lib/supabase/client'

export const requestBadge: Record<RequestStatus, string> = {
  requested: 'bg-muted text-foreground', ordered: 'bg-blue-100 text-blue-900', delivered: 'bg-green-100 text-green-900', declined: 'bg-red-100 text-red-900',
}
// "Fri 15 Nov", from a YYYY-MM-DD date on this device's calendar.
export const shortDay = (day: string) => new Date(`${day}T00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })

// The tech's own requests on this job, newest first, each with the status the office set. No price: the row has none.
export function MyRequests({ jobId, userId }: { jobId: string; userId: string }) {
  // Re-read every 15 s (and on window focus), so the office's answer shows up; each read signs fresh photo links.
  const load = useQuery({ queryKey: myRequestsKey(jobId), queryFn: () => fetchMyRequests(createClient(), jobId, userId), refetchInterval: 15_000 })
  if (!load.data) return load.isError ? <LoadError phone what="your requests" onRetry={() => load.refetch()} /> : null
  if (load.data.length === 0) return null
  return (
    <ul className="flex flex-col" aria-label="My requests on this job">
      {load.data.map((r) => (
        <li key={r.id} className="flex flex-col gap-1 border-b py-2">
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="min-w-0 font-medium break-words">{r.description}</span>
            <span className="whitespace-nowrap">{r.quantity} {r.unit}</span>
            <span className={`rounded-full px-2 ${requestBadge[r.status]}`}>{requestStatusLabel[r.status]}</span>
          </p>
          {r.status_note && <p className="break-words">{requestStatusLabel[r.status]}: {r.status_note}</p>}
          {r.needed_by && <p className="text-muted-foreground">needed by {shortDay(r.needed_by)}</p>}
          {r.note && <p className="break-words whitespace-pre-wrap text-muted-foreground">{r.note}</p>}
          {r.photos.length > 0 && (
            <ul className="flex flex-wrap gap-2">
              {r.photos.map((p) => <li key={p.id}><Thumb photo={p} /></li>)}
            </ul>
          )}
        </li>
      ))}
    </ul>
  )
}
