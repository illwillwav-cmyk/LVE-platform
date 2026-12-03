'use client'
// Office only: bid against actual for one job. Hours, labour at the job's bid rate, material by the shared cost rule.
import { useQuery } from '@tanstack/react-query'
import { StateWord, worst } from '@/components/costs/state-word'
import { BilledToDate } from '@/components/job/billed-to-date'
import { LoadError } from '@/components/load-error'
import { budgetState, fetchJobCosts, jobCostsKey, type JobCost } from '@/lib/job-costing'
import { formatCents, formatHoursShort } from '@/lib/money'
import { createClient } from '@/lib/supabase/client'

const money = (c: number | null) => (c === null ? '—' : formatCents(c))
const dash = <span className="text-muted-foreground">–</span>

function Notes({ cost }: { cost: JobCost }) {
  return (
    <div className="flex flex-col gap-1 text-sm text-muted-foreground">
      {cost.uncostedLines > 0 && (
        <p>{cost.uncostedLines} material {cost.uncostedLines === 1 ? 'line has' : 'lines have'} no cost. {cost.uncostedLines === 1 ? 'It counts' : 'They count'} as $0.</p>
      )}
      {cost.hasEstimate && cost.missingRate && <p>No labor rate on this bid: labor cost isn&rsquo;t shown.</p>}
      <p>Material is at PO cost where the job&rsquo;s PO has one, else catalogue cost.</p>
    </div>
  )
}

function NoEstimate({ cost }: { cost: JobCost }) {
  return (
    <div className="flex flex-col gap-2 text-sm">
      <p role="status" className="rounded-md border bg-muted px-3 py-2">No estimate — no budget to compare against.</p>
      <p className="tabular-nums">
        Hours used {formatHoursShort(cost.actual.hours)} · Labor cost {money(cost.actual.labourCents)} · Material {formatCents(cost.actual.materialCents)}
        {' · '}Cost to date {money(cost.actual.costCents)}
      </p>
      {cost.actual.labourCents === null && <p className="text-muted-foreground">No bid labor rate on this job: labor cost isn&rsquo;t shown.</p>}
      <BilledToDate jobId={cost.jobId} />
      <Notes cost={cost} />
    </div>
  )
}

export function CostsTab({ jobId }: { jobId: string }) {
  const load = useQuery({
    queryKey: jobCostsKey(jobId),
    queryFn: () => fetchJobCosts(createClient(), [jobId]),
    refetchInterval: 30_000,
  })
  if (load.isError) return <LoadError what="the job's costs" onRetry={() => load.refetch()} />
  const cost = load.data?.get(jobId)
  if (!cost) {
    return (
      <div className="flex flex-col gap-2" aria-busy="true" aria-label="Loading costs">
        {[0, 1, 2, 3].map((i) => <div key={i} className="h-6 animate-pulse rounded bg-muted" />)}
      </div>
    )
  }
  if (!cost.hasEstimate) return <NoEstimate cost={cost} />

  const materialState = budgetState(cost.actual.materialCents, cost.bid.materialCents)
  const labourState = cost.actual.labourCents === null ? null : budgetState(cost.actual.labourCents, cost.bid.labourCents)
  return (
    <div className="flex flex-col gap-3">
      <h2 className="font-medium">Bid against actual</h2>
      <div className="relative overflow-x-auto">{/* relative: the sr-only header text scrolls with the table, not the page */}
        <table className="w-full text-sm tabular-nums [&_td]:px-1.5 [&_th]:px-1.5">
          <thead>
            <tr className="border-b text-left whitespace-nowrap text-muted-foreground">
              <th className="py-1">Section</th><th className="text-right">Hours bid</th><th className="text-right">Used</th>
              <th className="text-right">Left</th><th className="text-right">Labor bid</th><th className="text-right">Actual</th>
              <th><span className="sr-only">State</span></th>
            </tr>
          </thead>
          <tbody>
            {cost.sections.map((s) => {
              const bidRow = s.sectionId !== null
              const ls = s.labourCents === null || !bidRow ? null : budgetState(s.labourCents, s.bidLabourCents)
              return (
                <tr key={s.sectionId ?? 'none'} className="border-b">
                  <td className="py-1 break-words max-sm:min-w-40">{s.name}</td>
                  <td className="text-right">{bidRow ? formatHoursShort(s.bidHours) : dash}</td>
                  <td className="text-right">{formatHoursShort(s.usedHours)}</td>
                  <td className="text-right">{bidRow ? formatHoursShort(s.bidHours - s.usedHours) : dash}</td>
                  <td className="text-right">{bidRow ? formatCents(s.bidLabourCents) : dash}</td>
                  <td className="text-right">{money(s.labourCents)}</td>
                  <td className="whitespace-nowrap"><StateWord state={bidRow ? worst(s.hoursState, ls) : null} /></td>
                </tr>
              )
            })}
          </tbody>
          <tfoot>
            <tr className="border-b font-medium">
              <td className="py-1">Total</td>
              <td className="text-right">{formatHoursShort(cost.bid.hours)}</td>
              <td className="text-right">{formatHoursShort(cost.actual.hours)}</td>
              <td className="text-right">{formatHoursShort(cost.bid.hours - cost.actual.hours)}</td>
              <td className="text-right">{formatCents(cost.bid.labourCents)}</td>
              <td className="text-right">{money(cost.actual.labourCents)}</td>
              <td className="whitespace-nowrap"><StateWord state={worst(cost.hoursState, labourState)} /></td>
            </tr>
            <tr className="font-medium">
              <td className="py-1">Material</td><td colSpan={3} />
              <td className="text-right">{formatCents(cost.bid.materialCents)}</td>
              <td className="text-right">{formatCents(cost.actual.materialCents)}</td>
              <td className="whitespace-nowrap"><StateWord state={materialState} /></td>
            </tr>
          </tfoot>
        </table>
      </div>
      <p className="text-sm tabular-nums">
        Value {formatCents(cost.valueCents)} · Bid cost {formatCents(cost.bid.costCents)} · Cost to date {money(cost.actual.costCents)}
        {cost.costState && cost.costState !== 'ok' && <> <StateWord state={cost.costState} /></>}
        {' · '}Profit if it ended now {money(cost.profitIfEndedCents)}
      </p>
      <BilledToDate jobId={jobId} />
      <Notes cost={cost} />
    </div>
  )
}
