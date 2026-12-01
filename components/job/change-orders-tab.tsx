'use client'
// Office only: change orders carry money. The job page sits in the office layout.
import { useQuery } from '@tanstack/react-query'
import Link from 'next/link'
import { useState } from 'react'
import { AddChangeOrderDialog } from '@/components/job/add-change-order-dialog'
import { LoadError } from '@/components/load-error'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { changeOrdersKey, CO_METHODS, coLabel, contractTotals, fetchChangeOrders, type ChangeOrderRow } from '@/lib/change-orders'
import { baselineMoney, type JobData } from '@/lib/jobs'
import { formatCents } from '@/lib/money'
import { sumMoney } from '@/lib/pricing'
import { createClient } from '@/lib/supabase/client'

export const shortDate = (at: string) => new Date(at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
export const approvalText = (c: Pick<ChangeOrderRow, 'co_approved_by' | 'co_approval_method' | 'co_approved_at'>) =>
  c.co_approved_at
    ? `${c.co_approved_by} · ${CO_METHODS.find((m) => m.id === c.co_approval_method)?.label ?? c.co_approval_method} · ${shortDate(c.co_approved_at)}`
    : 'Not approved yet'

export const useChangeOrders = (jobId: string) =>
  useQuery({ queryKey: changeOrdersKey(jobId), queryFn: () => fetchChangeOrders(createClient(), jobId) })

// "Original bid $48,200 · Change orders +$6,150 · Contract $54,350 (1 pending)". The original is the baseline's rows
// that no CO added, which the database holds equal to the accepted value.
export function ContractLine({ jobId, baseline, hasEstimate }: { jobId: string; baseline: JobData['baseline']; hasEstimate: boolean }) {
  const { data: cos } = useChangeOrders(jobId)
  if (!cos) return null
  const original = sumMoney(baseline.filter((b) => b.change_order_id === null).map(baselineMoney)).sellCents
  const t = contractTotals(hasEstimate ? original : 0, cos)
  return (
    <p className="text-sm tabular-nums">
      {hasEstimate ? `Original bid ${formatCents(t.originalCents)}` : 'No original estimate'}
      {' · '}Change orders {t.changeOrdersCents < 0 ? '' : '+'}{formatCents(t.changeOrdersCents)}
      {' · '}<b>Contract {formatCents(t.contractCents)}</b>
      {t.pending > 0 && <span className="text-muted-foreground"> ({t.pending} pending)</span>}
    </p>
  )
}

export function ChangeOrdersTab({ data }: { data: JobData }) {
  const { job, baseline } = data
  const load = useChangeOrders(job.id)
  const [adding, setAdding] = useState(false)
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="font-medium">Change orders</h2>
        {job.status === 'active' && <Button size="sm" className="ml-auto" onClick={() => setAdding(true)}>New change order</Button>}
      </div>
      <ContractLine jobId={job.id} baseline={baseline} hasEstimate={!!job.estimate_id} />
      {load.isError ? <LoadError what="the change orders" onRetry={() => load.refetch()} />
        : !load.data ? <p className="text-sm text-muted-foreground">Loading…</p>
        : load.data.length === 0 ? <p className="text-sm text-muted-foreground">No change orders. Add one when the customer changes the work.</p>
        : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm tabular-nums [&_td]:px-1.5 [&_th]:px-1.5">
              <thead>
                <tr className="border-b text-left whitespace-nowrap text-muted-foreground">
                  <th className="py-1">CO</th><th>Estimate</th><th>Title</th><th>Status</th><th className="text-right">Value</th><th>Approved</th>
                </tr>
              </thead>
              <tbody>
                {load.data.map((c) => (
                  <tr key={c.id} className="border-b">
                    <td className="py-1 font-mono whitespace-nowrap">{coLabel(c.change_order_no)}</td>
                    <td><Link className="underline" href={`/estimates/${c.id}`}>E-{c.estimate_number}</Link></td>
                    <td className="break-words">{c.title}</td>
                    <td><Badge variant="outline" className="capitalize">{c.status === 'accepted' ? 'approved' : c.status}</Badge></td>
                    <td className="text-right">{formatCents(c.value_cents)}</td>
                    <td>{approvalText(c)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      {adding && <AddChangeOrderDialog jobId={job.id} onClose={() => setAdding(false)} />}
    </div>
  )
}
