'use client'
// Office only: work in progress. Earned on cost to date ÷ bid cost (capped at 100 %), work done from tasks beside it.
import { cn } from 'cn'
import { JobCell } from '@/components/costs/job-cell'
import { StudioCard, TBL, TBL_CELL, TBL_HEAD } from '@/components/ui/studio-page'
import { bidSections, jobCost, wipRow, workDonePct, type JobBilledRow, type JobCost, type WipTask } from '@/lib/job-costing'
import type { JobListRow } from '@/lib/jobs'
import { formatCents } from '@/lib/money'

const money = (c: number | null) => (c === null ? '—' : formatCents(c))
const TD = cn(TBL_CELL, 'text-right')
const TH = cn(TBL_HEAD, 'text-right')
const pct = (p: number | null) => (p === null ? '—' : `${Math.round(p * 100)}%`)
const sum = (xs: (number | null)[]) => xs.reduce<number>((a, x) => a + (x ?? 0), 0)

export function WipTable({ jobs, costs, tasks, billed }: {
  jobs: JobListRow[]; costs: Map<string, JobCost>; tasks: WipTask[]; billed: Map<string, JobBilledRow>
}) {
  const byJob = new Map<string, WipTask[]>()
  for (const t of tasks) byJob.set(t.job_id, [...(byJob.get(t.job_id) ?? []), t])
  const rows = jobs.filter((j) => j.status === 'active').map((job) => {
    const cost = costs.get(job.id) ?? jobCost([], [], null, job.id)
    return { job, cost, row: wipRow(cost, workDonePct(byJob.get(job.id) ?? [], bidSections(cost)), billed.get(job.id) ?? null) }
  })
  const r = rows.map((x) => x.row)
  return (
    <div className="flex flex-col gap-3">
      <StudioCard title="Work in progress" count={rows.length}>
        <div className="overflow-x-auto">
          <table className={cn(TBL, 'tabular-nums')}>
            <thead>
              <tr>
                <th className={cn(TBL_HEAD, 'left-0 z-[1]')}>Job</th><th className={TH}>Value</th><th className={TH}>Cost to date</th>
                <th className={TH}>Cost %</th><th className={TH}>Work done</th><th className={TH}>Earned</th>
                <th className={TH}>Billed</th><th className={TH}>Over/under billed</th><th className={TBL_HEAD}><span className="sr-only">Flag</span></th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && <tr><td colSpan={9} className={cn(TBL_CELL, 'text-ink2')}>No active jobs.</td></tr>}
              {rows.map(({ job, cost, row }) => (
                <tr key={job.id}>
                  <JobCell job={job} />
                  <td className={TD}>{cost.hasEstimate ? formatCents(row.valueCents) : '—'}</td>
                  <td className={TD}>{money(row.costToDateCents)}</td>
                  <td className={TD}>{pct(row.costPct)}</td>
                  <td className={TD}>{pct(row.workPct)}</td>
                  <td className={TD}>{money(row.earnedCents)}</td>
                  <td className={TD}>{money(row.billedCents)}</td>
                  <td className={cn(TD, 'whitespace-nowrap')}>
                    {row.overUnderCents === null ? '—' : `${formatCents(Math.abs(row.overUnderCents))} ${row.overUnderCents >= 0 ? 'over' : 'under'}`}
                  </td>
                  <td className={cn(TBL_CELL, 'whitespace-nowrap')}>{row.costAhead && <span className="font-medium text-status-prog-ink">Cost ahead of work</span>}</td>
                </tr>
              ))}
            </tbody>
            {rows.length > 0 && (
              <tfoot>
                <tr className="border-t border-line font-medium">
                  <td className={cn(TBL_CELL, 'sticky left-0 bg-surface')}>Total</td>
                  <td className={TD}>{formatCents(sum(r.map((x) => x.valueCents)))}</td>
                  <td className={TD}>{formatCents(sum(r.map((x) => x.costToDateCents)))}</td>
                  <td className={TBL_CELL} colSpan={2} />
                  <td className={TD}>{formatCents(sum(r.map((x) => x.earnedCents)))}</td>
                  <td className={TD}>{formatCents(sum(r.map((x) => x.billedCents)))}</td>
                  <td className={cn(TD, 'whitespace-nowrap')}>
                    {(() => { const n = sum(r.map((x) => x.overUnderCents)); return `${formatCents(Math.abs(n))} ${n >= 0 ? 'over' : 'under'}` })()}
                  </td>
                  <td className={TBL_CELL} />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </StudioCard>
      {rows.length > 0 && (
        <p className="text-sm tabular-nums" data-testid="wip-unbilled">
          Earned, not billed across jobs: {formatCents(sum(r.map((x) => Math.max(0, (x.earnedCents ?? 0) - (x.billedCents ?? 0)))))}
        </p>
      )}
      <p className="text-sm text-ink2">
        Earned is the value times cost to date ÷ bid cost, up to 100%. Over billed: billed more than earned. Totals leave out what isn&rsquo;t known.
      </p>
    </div>
  )
}
