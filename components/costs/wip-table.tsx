'use client'
// Office only: work in progress. Earned on cost to date ÷ bid cost (capped at 100 %), work done from tasks beside it.
import { JobCell } from '@/components/costs/job-cell'
import { bidSections, jobCost, wipRow, workDonePct, type JobBilledRow, type JobCost, type WipTask } from '@/lib/job-costing'
import type { JobListRow } from '@/lib/jobs'
import { formatCents } from '@/lib/money'

const money = (c: number | null) => (c === null ? '—' : formatCents(c))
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
      <div className="overflow-x-auto">
        <table className="w-full text-sm tabular-nums [&_td]:px-1.5 [&_th]:px-1.5">
          <thead>
            <tr className="border-b text-left whitespace-nowrap text-muted-foreground">
              <th className="py-1">Job</th><th className="text-right">Value</th><th className="text-right">Cost to date</th>
              <th className="text-right">Cost %</th><th className="text-right">Work done</th><th className="text-right">Earned</th>
              <th className="text-right">Billed</th><th className="text-right">Over/under billed</th><th><span className="sr-only">Flag</span></th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={9} className="py-2 text-muted-foreground">No active jobs.</td></tr>}
            {rows.map(({ job, cost, row }) => (
              <tr key={job.id} className="border-b">
                <JobCell job={job} />
                <td className="text-right">{cost.hasEstimate ? formatCents(row.valueCents) : '—'}</td>
                <td className="text-right">{money(row.costToDateCents)}</td>
                <td className="text-right">{pct(row.costPct)}</td>
                <td className="text-right">{pct(row.workPct)}</td>
                <td className="text-right">{money(row.earnedCents)}</td>
                <td className="text-right">{money(row.billedCents)}</td>
                <td className="text-right whitespace-nowrap">
                  {row.overUnderCents === null ? '—' : `${formatCents(Math.abs(row.overUnderCents))} ${row.overUnderCents >= 0 ? 'over' : 'under'}`}
                </td>
                <td className="whitespace-nowrap">{row.costAhead && <span className="font-medium text-amber-700 dark:text-amber-400">Cost ahead of work</span>}</td>
              </tr>
            ))}
          </tbody>
          {rows.length > 0 && (
            <tfoot>
              <tr className="font-medium">
                <td className="py-1">Total</td>
                <td className="text-right">{formatCents(sum(r.map((x) => x.valueCents)))}</td>
                <td className="text-right">{formatCents(sum(r.map((x) => x.costToDateCents)))}</td>
                <td colSpan={2} />
                <td className="text-right">{formatCents(sum(r.map((x) => x.earnedCents)))}</td>
                <td className="text-right">{formatCents(sum(r.map((x) => x.billedCents)))}</td>
                <td className="text-right whitespace-nowrap">
                  {(() => { const n = sum(r.map((x) => x.overUnderCents)); return `${formatCents(Math.abs(n))} ${n >= 0 ? 'over' : 'under'}` })()}
                </td>
                <td />
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      {rows.length > 0 && (
        <p className="text-sm tabular-nums" data-testid="wip-unbilled">
          Earned, not billed across jobs: {formatCents(sum(r.map((x) => Math.max(0, (x.earnedCents ?? 0) - (x.billedCents ?? 0)))))}
        </p>
      )}
      <p className="text-sm text-muted-foreground">
        Earned is the value times cost to date ÷ bid cost, up to 100%. Over billed: billed more than earned. Totals leave out what isn&rsquo;t known.
      </p>
    </div>
  )
}
