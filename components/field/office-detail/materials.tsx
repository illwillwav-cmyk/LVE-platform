'use client'

import { useQuery } from '@tanstack/react-query'
import { requestStatusLabel, REQUEST_STATUSES } from '@/lib/material-requests'
import { fetchOfficeMaterials, officeDetailKey } from '@/lib/office-detail'
import { poStatusMeta } from '@/lib/purchasing'
import { createClient } from '@/lib/supabase/client'
import { Block, Loaded } from './block'

export function OfficeMaterials({ jobId }: { jobId: string }) {
  const q = useQuery({ queryKey: officeDetailKey(jobId, 'materials'), queryFn: () => fetchOfficeMaterials(createClient(), jobId), refetchInterval: 30_000 })
  return (
    <Block title="Materials and POs" href={`/jobs/${jobId}?tab=materials`} linkText="Purchasing in office">
      <Loaded q={q} what="the POs">{({ pos, requests }) => (
        <>
          {pos.length === 0 ? <p className="text-ink-muted">No POs yet.</p> : (
            <ul className="flex flex-col gap-2">
              {pos.map((po) => (
                <li key={po.id} className="flex flex-col">
                  <span className="break-words"><span className="font-medium">{po.po_number || 'No PO number'}</span> · {po.vendor_name || 'No vendor'}</span>
                  <span className="text-ink-muted tabular-nums">
                    {poStatusMeta(po.status).label} · {po.lines} {po.lines === 1 ? 'line' : 'lines'} · ordered {po.ordered} · received {po.received}{po.onSite ? ' · on site' : ''}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <p>
            Material requests:{' '}
            {REQUEST_STATUSES.some((s) => requests[s]) ? REQUEST_STATUSES.filter((s) => requests[s]).map((s) => `${requestStatusLabel[s]} ${requests[s]}`).join(' · ') : 'none'}
          </p>
        </>
      )}</Loaded>
    </Block>
  )
}
