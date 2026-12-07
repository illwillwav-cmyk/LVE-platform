'use client'
// Office only: completed jobs, gross profit (value less labour and material) against the bid.
// Gross margin leaves overhead out; net margin takes it off at the estimate's overhead % (lib/job-costing.ts).
import { cn } from 'cn'
import { JobCell } from '@/components/costs/job-cell'
import { Segmented } from '@/components/plans/pin-list'
import { StudioCard, TBL, TBL_CELL, TBL_HEAD } from '@/components/ui/studio-page'
import { inLastDays, jobCost, profitRow, profitTotals, type JobCost } from '@/lib/job-costing'
import { jobLabel } from '@/lib/job-common'
import type { JobListRow } from '@/lib/jobs'
import { formatBp, formatCents } from '@/lib/money'

const money = (c: number | null) => (c === null ? '—' : formatCents(c))
const TD = cn(TBL_CELL, 'text-right')
const TH = cn(TBL_HEAD, 'text-right')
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
      <StudioCard title="Profit" count={listed.length} actions={
        <Segmented label="Finished in" value={String(days)} onChange={(v) => onDays(WINDOWS.find(([, d]) => String(d) === v)![1])}
          options={WINDOWS.map(([label, d]) => ({ id: String(d), label }))} className="max-w-full overflow-x-auto" />
      }>
        <div className="overflow-x-auto">
          <table className={cn(TBL, 'tabular-nums')}>
            <thead>
              <tr>
                <th className={cn(TBL_HEAD, 'left-0 z-[1]')}>Job</th><th className={TBL_HEAD}>Finished</th><th className={TH}>Value</th><th className={TH}>Bid cost</th>
                <th className={TH}>Actual cost</th><th className={TH}>Gross profit</th><th className={TH}>Gross margin</th>
                <th className={TH}>Net margin</th><th className={TH}>Bid gross margin</th><th className={TH}>Bid net margin</th>
              </tr>
            </thead>
            <tbody>
              {listed.length === 0 && <tr><td colSpan={10} className={cn(TBL_CELL, 'text-ink2')}>No completed jobs in this time.</td></tr>}
              {listed.map(({ job, row }) => (
                <tr key={job.id}>
                  <JobCell job={job} />
                  <td className={cn(TBL_CELL, 'whitespace-nowrap')}>{row.finishedAt ? day.format(new Date(row.finishedAt)) : '—'}</td>
                  <td className={TD}>{money(row.valueCents)}</td>
                  <td className={TD}>{money(row.bidCostCents)}</td>
                  <td className={TD}>{money(row.actualCostCents)}</td>
                  <td className={TD}>{money(row.profitCents)}</td>
                  <td className={TD}>{pct(row.marginBp)}</td>
                  <td className={TD}>{pct(row.netMarginBp)}</td>
                  <td className={TD}>{pct(row.bidMarginBp)}</td>
                  <td className={TD}>{pct(row.bidNetMarginBp)}</td>
                </tr>
              ))}
            </tbody>
            {listed.length > 0 && (
              <tfoot>
                <tr className="border-t border-line font-medium">
                  <td className={cn(TBL_CELL, 'sticky left-0 bg-surface')} colSpan={2}>Total</td>
                  <td className={TD}>{formatCents(total.valueCents)}</td>
                  <td className={TD}>{formatCents(total.bidCostCents)}</td>
                  <td className={TD}>{formatCents(total.actualCostCents)}</td>
                  <td className={TD}>{formatCents(total.profitCents)}</td>
                  <td className={TD}>{pct(total.marginBp)}</td>
                  <td className={TD}>{pct(total.netMarginBp)}</td>
                  <td className={TBL_CELL} colSpan={2} />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </StudioCard>
      <p className="text-sm text-ink2">
        A job finishes on its last check-out.
        {total.leftOut.length > 0 && <> Totals leave out {total.leftOut.map((id) => {
          const j = listed.find((l) => l.job.id === id)!.job
          return jobLabel(j.job_number, j.phase_no)
        }).join(', ')}: no estimate or no labor rate, so no value or cost to add.</>}
      </p>
    </div>
  )
}
