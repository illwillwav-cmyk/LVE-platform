import Link from 'next/link'
import { StatusChip } from '@/components/ui/status-chip'
import { CARD_BODY, StudioCard, TOUCH } from '@/components/ui/studio-page'
import type { JobBilledRow, JobCost } from '@/lib/job-costing'
import { formatCents } from '@/lib/money'

const LINK = `inline-flex items-center underline underline-offset-2 ${TOUCH}`
const day = (key: string) => new Date(`${key}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' })

// % complete as a ring, then billed, days left, the first risk, and material received against the bid.
export function JobHealthCard({ jobId, pct, cost, billed, daysLeft, pastDue, risk }: {
  jobId: string; pct: number; cost: JobCost | undefined; billed: JobBilledRow | null | undefined
  daysLeft: number | null; pastDue: boolean; risk: string | null
}) {
  const p = Math.round(pct * 100)
  const mat = cost && { used: cost.actual.materialCents, bid: cost.bid.materialCents }
  const matPct = mat && mat.bid > 0 ? Math.round((mat.used / mat.bid) * 100) : null
  return (
    <StudioCard title="Job health">
      <div className={`${CARD_BODY} flex flex-col gap-4 text-sm max-sm:text-base`}>
        <div className="flex flex-wrap items-center gap-4">
          <div role="img" aria-label={`${p}% complete`} className="relative size-24 shrink-0">
            <svg viewBox="0 0 36 36" className="size-full -rotate-90">
              <circle cx="18" cy="18" r="15.5" fill="none" strokeWidth="4" className="stroke-sunken" />
              <circle cx="18" cy="18" r="15.5" fill="none" strokeWidth="4" strokeLinecap="round" pathLength={100} strokeDasharray={`${p} 100`} className="stroke-navy" />
            </svg>
            <span className="absolute inset-0 flex flex-col items-center justify-center leading-tight">
              <b className="text-lg tabular-nums">{p}%</b><small className="text-xs text-ink-muted">complete</small>
            </span>
          </div>
          <dl className="grid min-w-0 flex-[1_1_150px] grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-1.5 [&_dd]:text-right [&_dd]:font-medium [&_dt]:text-ink-muted">
            <dt>Billed</dt>
            <dd>
              {billed ? <span className="tabular-nums">{formatCents(Number(billed.billed_cents))} <small className="font-normal text-ink-muted">as of {day(billed.as_of)}</small></span>
                : <>Not entered · <Link className={LINK} href={`/jobs/${jobId}?tab=costs`}>Update on Costs</Link></>}
            </dd>
            <dt>Days left</dt>
            <dd className={pastDue ? 'text-status-block-ink' : 'tabular-nums'}>{pastDue ? 'Past due' : daysLeft === null ? '—' : `${daysLeft} work day${daysLeft === 1 ? '' : 's'}`}</dd>
            <dt>Risk</dt>
            <dd>
              {risk ? <Link className={`${LINK} max-w-full justify-end no-underline`} href={`/jobs/${jobId}?tab=roadblocks`}><StatusChip tone="block" className="max-w-full min-w-0 shrink"><span className="truncate">{risk}</span></StatusChip></Link>
                : <span className="text-status-done-ink">None</span>}
            </dd>
          </dl>
        </div>
        {mat && (
          <div>
            <div className="mb-1.5 flex flex-wrap justify-between gap-2"><b>Material to date</b>
              <span className="tabular-nums">{formatCents(mat.used)}{mat.bid > 0 ? ` / ${formatCents(mat.bid)}` : ' (no bid)'}</span>
            </div>
            {matPct !== null && (
              <>
                <div className="relative h-2 rounded-full bg-sunken">
                  <i className="block h-full rounded-full bg-navy/70" style={{ width: `${Math.min(100, matPct)}%` }} />
                  <b aria-hidden className="absolute -top-0.5 h-3 w-0.5 bg-ink" style={{ left: `${Math.min(100, p)}%` }} title={`${p}% complete`} />
                </div>
                <p className="mt-1.5 text-xs text-ink-muted max-sm:text-base">
                  {matPct}% received vs {p}% complete. Tick = work complete.
                  {!!cost?.uncostedLines && ` ${cost.uncostedLines} line${cost.uncostedLines === 1 ? ' has' : 's have'} no cost.`}
                </p>
              </>
            )}
          </div>
        )}
      </div>
    </StudioCard>
  )
}
