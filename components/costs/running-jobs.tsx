'use client'
// Office only: the job-costs dashboard. Five tiles, then every active job worst first.
import { cn } from 'cn'
import { JobCell } from '@/components/costs/job-cell'
import { CARD_FRAME, StudioCard, TBL, TBL_CELL, TBL_HEAD } from '@/components/ui/studio-page'
import { StateWord } from '@/components/costs/state-word'
import { costTiles, jobCost, jobState, runningOrder, type JobCost } from '@/lib/job-costing'
import type { JobListRow } from '@/lib/jobs'
import { formatBp, formatCents, formatHoursShort } from '@/lib/money'

const money = (c: number | null) => (c === null ? '—' : formatCents(c))
const TD = cn(TBL_CELL, 'text-right')
const TH = cn(TBL_HEAD, 'text-right')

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
          <div key={label} className={cn(CARD_FRAME, 'min-w-0 gap-1 p-4')}>
            <div className="text-xs font-medium text-ink-muted">{label}</div>
            <div className="text-[26px] leading-tight font-bold tracking-[-.02em] break-words text-ink tabular-nums max-sm:text-xl" data-testid={`tile-${label}`}>{value}</div>
          </div>
        ))}
      </div>
      {t.costUnknown > 0 && <p className="text-sm text-ink2">Cost to date leaves out labor on jobs with no labor rate or no estimate.</p>}
      <StudioCard title="Running jobs" count={rows.length}>
        <div className="overflow-x-auto">
          <table className={cn(TBL, 'tabular-nums')}>
            <thead>
              <tr>
                <th className={cn(TBL_HEAD, 'left-0 z-[1]')}>Job</th><th className={TBL_HEAD}>Customer</th><th className={TH}>Value</th><th className={TH}>Bid cost</th>
                <th className={TH}>Cost to date</th><th className={TH}>Hours used of bid</th><th className={TBL_HEAD}>State</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && <tr><td colSpan={7} className={cn(TBL_CELL, 'text-ink2')}>No active jobs.</td></tr>}
              {rows.map((c) => {
                const job = active.get(c.jobId)!
                return (
                  <tr key={c.jobId}>
                    <JobCell job={job} />
                    <td className={cn(TBL_CELL, 'break-words')}>{job.customer_name}</td>
                    <td className={TD}>{c.hasEstimate ? formatCents(c.valueCents) : '—'}</td>
                    <td className={TD}>{c.hasEstimate ? formatCents(c.bid.costCents) : '—'}</td>
                    <td className={TD}>{money(c.actual.costCents)}</td>
                    <td className={cn(TD, 'whitespace-nowrap')}>
                      {c.hasEstimate ? `${formatHoursShort(c.actual.hours)} of ${formatHoursShort(c.bid.hours)}` : `${formatHoursShort(c.actual.hours)}, no estimate`}
                    </td>
                    <td className={TBL_CELL}><StateWord state={jobState(c)} /></td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </StudioCard>
    </div>
  )
}

