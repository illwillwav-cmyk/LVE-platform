'use client'

import { useQuery } from '@tanstack/react-query'
import Link from 'next/link'
import { phoenixDay } from '@/lib/az-clock'
import { formatDay } from '@/lib/closeout'
import { fetchOfficeEstimate, officeDetailKey, type OfficeDetailJob } from '@/lib/office-detail'
import { rfiStatusLabel } from '@/lib/rfi-queries'
import { createClient } from '@/lib/supabase/client'
import { Block, Loaded } from './block'

export function OfficeEstimateRfis({ job }: { job: OfficeDetailJob }) {
  const q = useQuery({ queryKey: officeDetailKey(job.id, 'estimate'), queryFn: () => fetchOfficeEstimate(createClient(), job) })
  return (
    <Block title="Estimate and RFIs" href={`/jobs/${job.id}?tab=rfis`} linkText="RFIs in office">
      <Loaded q={q} what="the estimate and RFIs">{({ estimate, proposal, rfis }) => (
        <>
          {estimate ? (
            <div className="flex flex-col">
              <Link href={`/estimates/${estimate.id}?tab=proposal`} className="flex min-h-11 items-center break-words underline">
                Estimate #{estimate.estimate_number} · {estimate.title}
              </Link>
              {proposal?.token && proposal.sent_at
                ? <a href={`/p/${proposal.token}/pdf`} target="_blank" rel="noreferrer" className="flex min-h-11 items-center underline">Proposal PDF</a>
                : <p className="text-ink-muted">Proposal not sent.</p>}
              {proposal?.scope && <p className="break-words whitespace-pre-wrap">{proposal.scope}</p>}
            </div>
          ) : <p className="text-ink-muted">No estimate on this job.</p>}
          <h4 className="font-medium">RFIs</h4>
          {rfis.length === 0 ? <p className="text-ink-muted">None.</p> : (
            <ul className="flex flex-col">
              {rfis.map((r) => (
                <li key={r.id}>
                  <Link href={job.estimate_id && r.estimate_id ? `/rfis/${r.id}?readonly=1` : `/rfis/${r.id}`} className="flex min-h-11 flex-col justify-center py-1 underline">
                    <span className="break-words">{r.number ?? 'Draft'} · {r.subject || 'No subject'}</span>
                    <span className="text-sm text-ink-muted">
                      {rfiStatusLabel(r)}
                      {r.answered_at && ` by ${r.answered_name ?? 'the customer'} on ${formatDay(phoenixDay(new Date(r.answered_at)))}`}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </>
      )}</Loaded>
    </Block>
  )
}
