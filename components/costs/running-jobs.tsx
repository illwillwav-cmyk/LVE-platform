'use client'
// Office only: the job-costs dashboard. Five tiles, then every active job worst first.
import { JobCell } from '@/components/costs/job-cell'
import { StateWord } from '@/components/costs/state-word'
import { costTiles, jobCost, jobState, runningOrder, type JobCost } from '@/lib/job-costing'
import type { JobListRow } from '@/lib/jobs'
import { formatBp, formatCents, formatHoursShort } from '@/lib/money'

const money = (c: number | null) => (c === null ? '—' : formatCents(c))

export function RunningJobs({ jobs, costs, finished, now }: {
  jobs: JobListRow[]; costs: Map<string, JobCost>; finished: Map<string, string>; now: Date
}) {
  const t = costTiles(jobs, costs, finished, now)
  const active = new Map(jobs.filter((j) => j.status === 'active').map((j) => [j.id, j]))
  // A job with nothing logged and no estimate still lists, with dashes.
  const rows = runningOrder([...active.keys()].map((id) => costs.get(id) ?? jobCost([], [], null, id)))
  const tiles = [
    ['Contract value', formatCents(t.activeValueCents)],
    ['Cost to date', formatCents(t.activeCostCents) + (t.costUnknown ? ` + ${t.costUnknown} unknown` : '')],
    ['Jobs over budget', String(t.overCount)],
    ['Gross margin, last 90 days', formatBp(t.marginBp)],
    ['Net margin, last 90 days', formatBp(t.netMarginBp)],
  ]
  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {tiles.map(([label, value]) => (
          <div key={label} className="min-w-0 rounded-md border p-3">
            <div className="text-xs text-muted-foreground">{label}</div>
            <div className="text-lg font-semibold break-words tabular-nums" data-testid={`tile-${label}`}>{value}</div>
          </div>
        ))}
      </div>
      {t.costUnknown > 0 && <p className="text-sm text-muted-foreground">Cost to date leaves out labor on jobs with no labor rate or no estimate.</p>}
      <div className="overflow-x-auto">
        <table className="w-full text-sm tabular-nums [&_td]:px-1.5 [&_th]:px-1.5">
          <thead>
            <tr className="border-b text-left whitespace-nowrap text-muted-foreground">
              <th className="py-1">Job</th><th>Customer</th><th className="text-right">Value</th><th className="text-right">Bid cost</th>
              <th className="text-right">Cost to date</th><th className="text-right">Hours used of bid</th><th>State</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={7} className="py-2 text-muted-foreground">No active jobs.</td></tr>}
            {rows.map((c) => {
              const job = active.get(c.jobId)!
              return (
                <tr key={c.jobId} className="border-b">
                  <JobCell job={job} />
                  <td className="break-words">{job.customer_name}</td>
                  <td className="text-right">{c.hasEstimate ? formatCents(c.valueCents) : '—'}</td>
                  <td className="text-right">{c.hasEstimate ? formatCents(c.bid.costCents) : '—'}</td>
                  <td className="text-right">{money(c.actual.costCents)}</td>
                  <td className="text-right whitespace-nowrap">
                    {c.hasEstimate ? `${formatHoursShort(c.actual.hours)} of ${formatHoursShort(c.bid.hours)}` : `${formatHoursShort(c.actual.hours)}, no estimate`}
                  </td>
                  <td><StateWord state={jobState(c)} /></td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}

