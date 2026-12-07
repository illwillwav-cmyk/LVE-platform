'use client'
// Office home widget: Jobs at risk, the three active jobs whose bid hours run furthest ahead of their work done.
// Office only (it reads the dashboard's costing figures).
import { cn } from 'cn'
import Link from 'next/link'
import { PlaceholderRows } from '@/components/home/widgets/placeholder-rows'
import { useDashboard } from '@/components/home/widgets/use-dashboard'
import { LoadError } from '@/components/load-error'
import { StatusChip } from '@/components/ui/status-chip'
import { CARD_BODY, StudioCard } from '@/components/ui/studio-page'
import type { RiskState } from '@/lib/dashboard'

const SHOWN = 3
const STATE: Record<RiskState, { word: string; tone: 'block' | 'prog' | 'done'; bar: string }> = {
  risk: { word: 'At risk', tone: 'block', bar: 'bg-status-block' },
  watch: { word: 'Watch', tone: 'prog', bar: 'bg-status-prog' },
  ok: { word: 'Healthy', tone: 'done', bar: 'bg-status-done' },
}
const pct = (f: number) => `${Math.round(f * 100)}%`

function Meter({ label, value, tone }: { label: string; value: number; tone: string }) {
  return (
    <>
      <span>{label}</span>
      <span aria-hidden className="h-2 min-w-0 overflow-hidden rounded bg-line2"><span className={cn('block h-full', tone)} style={{ width: pct(Math.min(value, 1)) }} /></span>
      <span className="text-right text-ink2 tabular-nums">{pct(value)}</span>
    </>
  )
}

export function RiskWidget() {
  const q = useDashboard()
  const risk = q.data?.risk
  const atRisk = risk?.filter((r) => r.state === 'risk').length ?? 0
  return (
    <StudioCard title="Jobs at risk" count={risk && atRisk} className="h-full @container" actions={
      <span className="flex flex-wrap gap-3 text-ink-muted max-md:text-base">
        <span className="inline-flex items-center gap-1.5"><i aria-hidden className="size-2.5 rounded-[3px] bg-navy" />% complete</span>
        <span className="inline-flex items-center gap-1.5"><i aria-hidden className="size-2.5 rounded-[3px] bg-status-prog" />% hours used</span>
      </span>
    }>
      {q.isPending ? <div className={CARD_BODY}><PlaceholderRows count={2} /></div>
        : q.isError || !risk ? <div className={CARD_BODY}><LoadError what="jobs at risk" onRetry={() => q.refetch()} /></div>
          : risk.length === 0 ? <p className={cn(CARD_BODY, 'text-sm text-ink-muted max-md:text-base')}>No active job has bid hours yet.</p> : (
            <ul className="grid grid-cols-1 divide-y divide-line2 @xl:grid-cols-3 @xl:divide-x @xl:divide-y-0">
              {risk.slice(0, SHOWN).map((r) => {
                const s = STATE[r.state]
                return (
                  <li key={r.jobId} className="flex min-w-0 flex-col gap-2 px-4 py-3.5" data-risk-job={r.label}>
                    <Link href={`/jobs/${r.jobId}?tab=costs`} className="flex min-w-0 items-center gap-2 rounded-md hover:underline pointer-coarse:min-h-11">
                      <StatusChip tone={s.tone} className="max-md:text-base">{s.word}</StatusChip>
                      <span className="min-w-0 truncate text-[13px] font-semibold text-ink max-md:text-base">{r.label}</span>
                    </Link>
                    <div className="grid grid-cols-[auto_1fr_auto] items-center gap-x-2 gap-y-1 text-xs text-ink-muted max-md:text-base">
                      <Meter label="Done" value={r.donePct} tone="bg-navy" />
                      <Meter label="Hours" value={r.hoursPct} tone={s.bar} />
                    </div>
                    <p className="text-xs text-ink2 tabular-nums max-md:text-base">
                      {Math.round(r.usedHours)} h used of {Math.round(r.bidHours)} h bid
                    </p>
                  </li>
                )
              })}
            </ul>
          )}
    </StudioCard>
  )
}
