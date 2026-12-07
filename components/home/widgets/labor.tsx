'use client'
// Office home widget: each active job's hours logged against its bid hours (job costing's jobCost, as on /costs).
import Link from 'next/link'
import { useState } from 'react'
import { PlaceholderRows } from '@/components/home/widgets/placeholder-rows'
import { useDashboard } from '@/components/home/widgets/use-dashboard'
import { LoadError } from '@/components/load-error'
import { CARD_BODY, StudioCard } from '@/components/ui/studio-page'
import { CONTROL } from '@/components/home/widgets/placeholder-rows'
import { Button } from '@/components/ui/button'
import { laborFigure } from '@/lib/dashboard'
import { formatCents } from '@/lib/money'

const TOP = 10
export const hrs = (h: number) => `${Math.round(h * 10) / 10} h`

export function LaborWidget() {
  const q = useDashboard()
  const [showAll, setShowAll] = useState(false)
  const labor = q.data?.labor
  const rows = labor ? (showAll ? labor.rows : labor.rows.slice(0, TOP)) : []
  return (
    <StudioCard title="Labor: bid vs actual" className="h-full">
      <div className={`${CARD_BODY} flex flex-col gap-3`}>
      {q.isPending ? <PlaceholderRows count={3} /> : q.isError || !labor ? <LoadError what="labor" onRetry={() => q.refetch()} /> : (
        <>
          <p className="text-sm tabular-nums" data-testid="labor-week">
            This week <strong>{hrs(labor.weekHours)}</strong> · labor <strong>{formatCents(labor.weekLabourCents)}</strong>
            {labor.weekUnrated && <span className="text-muted-foreground"> (some hours have no bid rate)</span>}
          </p>
          {labor.rows.length === 0 ? <p className="text-sm text-muted-foreground">No active job has hours yet.</p> : (
            <ul className="flex flex-col gap-2 text-sm">
              {rows.map((r) => (
                <li key={r.jobId} className="flex flex-col gap-1" data-labor-job={r.label}>
                  <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                    <Link href={`/jobs/${r.jobId}`} className="min-w-0 font-medium break-words underline-offset-2 hover:underline">{r.label}</Link>
                    <span className={`tabular-nums ${r.over ? 'font-semibold text-destructive' : 'text-muted-foreground'}`}>
                      {laborFigure(r, hrs)}
                    </span>
                  </div>
                  {r.share !== null && (
                    <div aria-hidden className="h-2 w-full overflow-hidden rounded bg-muted">
                      <div className={`h-full ${r.over ? 'bg-destructive' : 'bg-primary'}`} style={{ width: `${Math.min(r.share, 1) * 100}%` }} />
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
          {labor.rows.length > TOP && !showAll && (
            <Button variant="ghost" size="sm" className={`${CONTROL} self-end`} onClick={() => setShowAll(true)}>Show all ({labor.rows.length})</Button>
          )}
        </>
      )}
      </div>
    </StudioCard>
  )
}
