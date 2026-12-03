'use client'
// Office only: completed jobs, gross profit (value less labour and material) against the bid.
// Gross margin leaves overhead out; net margin takes it off at the estimate's overhead % (lib/job-costing.ts).
import { JobCell } from '@/components/costs/job-cell'
import { Button } from '@/components/ui/button'
import { inLastDays, jobCost, profitRow, profitTotals, type JobCost } from '@/lib/job-costing'
import { jobLabel } from '@/lib/job-common'
import type { JobListRow } from '@/lib/jobs'
import { formatBp, formatCents } from '@/lib/money'

const money = (c: number | null) => (c === null ? '—' : formatCents(c))
const pct = (bp: number | null) => (bp === null ? '—' : formatBp(bp))
const WINDOWS = [['30 days', 30], ['90 days', 90], ['12 months', 365], ['All', null]] as const
export type Window = (typeof WINDOWS)[number][1]
const day = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' })

export function ProfitTable({ jobs, costs, finished, now, days, onDays }: {
  jobs: JobListRow[]; costs: Map<string, JobCost>; finished: Map<string, string>; now: Date; days: Window; onDays: (d: Window) => void
}) {
  // A job with no check-out has no finish date, so it shows under All only.
  const listed = jobs
    .filter((j) => j.status === 'complete' && (days === null || inLastDays(finished.get(j.id), days, now)))
    .map((j) => ({ job: j, row: profitRow(costs.get(j.id) ?? jobCost([], [], null, j.id), finished.get(j.id) ?? null) }))
    .sort((a, b) => (b.row.finishedAt ?? '').localeCompare(a.row.finishedAt ?? ''))
  const total = profitTotals(listed.map((l) => l.row))
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Finished in">
        {WINDOWS.map(([label, d]) => (
          <Button key={label} size="sm" variant={days === d ? 'default' : 'outline'} aria-pressed={days === d} onClick={() => onDays(d)}>{label}</Button>
        ))}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm tabular-nums [&_td]:px-1.5 [&_th]:px-1.5">
          <thead>
            <tr className="border-b text-left whitespace-nowrap text-muted-foreground">
              <th className="py-1">Job</th><th>Finished</th><th className="text-right">Value</th><th className="text-right">Bid cost</th>
              <th className="text-right">Actual cost</th><th className="text-right">Gross profit</th><th className="text-right">Gross margin</th>
              <th className="text-right">Net margin</th><th className="text-right">Bid gross margin</th><th className="text-right">Bid net margin</th>
            </tr>
          </thead>
          <tbody>
            {listed.length === 0 && <tr><td colSpan={10} className="py-2 text-muted-foreground">No completed jobs in this time.</td></tr>}
            {listed.map(({ job, row }) => (
              <tr key={job.id} className="border-b">
                <JobCell job={job} />
                <td className="whitespace-nowrap">{row.finishedAt ? day.format(new Date(row.finishedAt)) : '—'}</td>
                <td className="text-right">{money(row.valueCents)}</td>
                <td className="text-right">{money(row.bidCostCents)}</td>
                <td className="text-right">{money(row.actualCostCents)}</td>
                <td className="text-right">{money(row.profitCents)}</td>
                <td className="text-right">{pct(row.marginBp)}</td>
                <td className="text-right">{pct(row.netMarginBp)}</td>
                <td className="text-right">{pct(row.bidMarginBp)}</td>
                <td className="text-right">{pct(row.bidNetMarginBp)}</td>
              </tr>
            ))}
          </tbody>
          {listed.length > 0 && (
            <tfoot>
              <tr className="font-medium">
                <td className="py-1" colSpan={2}>Total</td>
                <td className="text-right">{formatCents(total.valueCents)}</td>
                <td className="text-right">{formatCents(total.bidCostCents)}</td>
                <td className="text-right">{formatCents(total.actualCostCents)}</td>
                <td className="text-right">{formatCents(total.profitCents)}</td>
                <td className="text-right">{pct(total.marginBp)}</td>
                <td className="text-right">{pct(total.netMarginBp)}</td>
                <td colSpan={2} />
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      <p className="text-sm text-muted-foreground">
        A job finishes on its last check-out.
        {total.leftOut.length > 0 && <> Totals leave out {total.leftOut.map((id) => {
          const j = listed.find((l) => l.job.id === id)!.job
          return jobLabel(j.job_number, j.phase_no)
        }).join(', ')}: no estimate or no labor rate, so no value or cost to add.</>}
      </p>
    </div>
  )
}
