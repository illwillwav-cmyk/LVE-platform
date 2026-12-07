'use client'

import { useQuery } from '@tanstack/react-query'
import { StateWord } from '@/components/costs/state-word'
import { coLabel } from '@/lib/change-orders'
import { budgetState } from '@/lib/job-costing'
import { formatCents, formatHoursShort } from '@/lib/money'
import { fetchOfficeBudget, officeDetailKey } from '@/lib/office-detail'
import { createClient } from '@/lib/supabase/client'
import { Block, Loaded } from './block'

const money = (c: number | null) => (c === null ? '—' : formatCents(c))

function Row({ label, bid, actual, state }: { label: string; bid: string; actual: string; state?: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[1fr_auto_auto] gap-x-3 tabular-nums">
      <span>{label}</span><span className="text-right text-ink-muted">{bid}</span>
      <span className="min-w-20 text-right">{actual} {state}</span>
    </div>
  )
}

export function OfficeBudget({ jobId }: { jobId: string }) {
  const q = useQuery({ queryKey: officeDetailKey(jobId, 'budget'), queryFn: () => fetchOfficeBudget(createClient(), jobId), refetchInterval: 30_000 })
  return (
    <Block title="Budget and costs" href={`/jobs/${jobId}?tab=costs`} linkText="Costs in office">
      <Loaded q={q} what="the costs">{({ cost, changeOrders }) => (
        <>
          {!cost || !cost.hasEstimate ? <p className="text-ink-muted">No estimate — no budget to compare against.</p> : (
            <div className="flex flex-col gap-1">
              <Row label="" bid="Budget" actual="Actual" />
              <Row label="Hours" bid={formatHoursShort(cost.bid.hours)} actual={formatHoursShort(cost.actual.hours)} state={<StateWord state={cost.hoursState} />} />
              <Row label="Labor" bid={formatCents(cost.bid.labourCents)} actual={money(cost.actual.labourCents)}
                state={cost.actual.labourCents !== null && <StateWord state={budgetState(cost.actual.labourCents, cost.bid.labourCents)} />} />
              <Row label="Material" bid={formatCents(cost.bid.materialCents)} actual={formatCents(cost.actual.materialCents)}
                state={<StateWord state={budgetState(cost.actual.materialCents, cost.bid.materialCents)} />} />
              <p className="tabular-nums">Value {formatCents(cost.valueCents)} · Profit if it ended now {money(cost.profitIfEndedCents)}</p>
            </div>
          )}
          <h4 className="font-medium">Change orders</h4>
          {changeOrders.length === 0 ? <p className="text-ink-muted">None.</p> : (
            <ul className="flex flex-col">
              {changeOrders.map((co) => (
                <li key={co.id}>
                  <a href={`/estimates/${co.id}`} className="flex min-h-11 items-center gap-2 underline">
                    <span className="font-mono">{coLabel(co.change_order_no)}</span>
                    <span className="min-w-0 flex-1 truncate">{co.title}</span>
                    <span className="capitalize text-ink-muted no-underline">{co.status}</span>
                    <span className="tabular-nums">{formatCents(co.value_cents)}</span>
                  </a>
                </li>
              ))}
            </ul>
          )}
        </>
      )}</Loaded>
    </Block>
  )
}
