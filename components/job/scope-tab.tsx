'use client'
// Office only by construction: it shows job_baseline, which a tech cannot read.
import { ContractLine, shortDate, useChangeOrders } from '@/components/job/change-orders-tab'
import { baselineByChangeOrder, CO_METHODS } from '@/lib/change-orders'
import { baselineMoney, type JobData } from '@/lib/jobs'
import { formatBp, formatCents, formatHours } from '@/lib/money'
import { sumMoney, type Money } from '@/lib/pricing'

function Cells({ m }: { m: Money }) {
  return (
    <>
      <td className="text-right">{formatHours(m.labourHours)}</td>
      <td className="text-right">{formatCents(m.materialCostCents)}</td>
      <td className="text-right">{formatCents(m.labourCostCents)}</td>
      <td className="text-right">{formatCents(m.sellCents)}</td>
      <td className="text-right">{formatBp(m.grossMarginBp)}</td>
      <td className="text-right">{formatBp(m.marginBp)}</td>
    </>
  )
}

export function ScopeTab({ jobId, baseline, hasEstimate }: { jobId: string; baseline: JobData['baseline']; hasEstimate: boolean }) {
  const { data: cos } = useChangeOrders(jobId)
  // "Change order 2 · E-1015 · approved by Pat Lee (Email), Nov 28"
  const heading = (coId: string | null) => {
    if (coId === null) return 'Accepted bid: frozen when the job was created'
    const c = cos?.find((x) => x.id === coId)
    if (!c) return 'Change order'
    const how = CO_METHODS.find((m) => m.id === c.co_approval_method)?.label ?? c.co_approval_method
    return `Change order ${c.change_order_no} · E-${c.estimate_number}${c.co_approved_at ? ` · approved by ${c.co_approved_by} (${how}), ${shortDate(c.co_approved_at)}` : ''}`
  }
  return (
    <div className="flex flex-col gap-2">
      <ContractLine jobId={jobId} baseline={baseline} hasEstimate={hasEstimate} />
      {!hasEstimate && <p className="text-sm text-muted-foreground">No estimate. This job was made from its site, so it has no accepted bid to show.</p>}
      {baseline.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm tabular-nums [&_td]:px-1.5 [&_th]:px-1.5">
            <thead>
              <tr className="border-b text-left whitespace-nowrap text-muted-foreground">
                <th className="py-1">Section</th><th className="text-right">Hours</th><th className="text-right">Material cost</th>
                <th className="text-right">Labor cost</th><th className="text-right">Sell</th><th className="text-right">Gross margin</th><th className="text-right">Net margin</th>
              </tr>
            </thead>
            {baselineByChangeOrder(baseline).map((g) => (
              <tbody key={g.changeOrderId ?? 'original'}>
                <tr><th colSpan={7} className="pt-3 pb-1 text-left font-medium">{heading(g.changeOrderId)}</th></tr>
                {g.rows.map((b) => (
                  <tr key={b.id} className="border-b">
                    <td className="py-1 break-words max-sm:min-w-40">
                      {b.section_name}
                      {b.is_alternate && <span className="ml-2 rounded-md border px-1.5 text-xs text-muted-foreground">Alternate</span>}
                    </td>
                    <Cells m={baselineMoney(b)} />
                  </tr>
                ))}
              </tbody>
            ))}
            <tfoot>
              <tr className="font-medium">
                <td className="py-1">Total</td>
                <Cells m={sumMoney(baseline.map(baselineMoney))} />
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </div>
  )
}
