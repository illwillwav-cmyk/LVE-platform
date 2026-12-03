'use client'

import type { useChecks } from '@/components/estimate/use-checks'
import { Button } from '@/components/ui/button'
import type { EstimateData } from '@/lib/estimate-data'
import { formatBp, formatCents, formatHours } from '@/lib/money'
import type { EstimateTotals } from '@/lib/pricing'

export function TotalsBar(props: {
  id: string
  data: EstimateData
  totals: EstimateTotals
  checks: ReturnType<typeof useChecks>
  checksOpen: boolean
  onChecks: () => void
  settingsOpen: boolean
  onSettings: () => void
}) {
  const { id, data, totals, checks, checksOpen, onChecks, settingsOpen, onSettings } = props
  const { estimate: est, version } = data

  return (
    <div className="sticky top-0 z-10 flex flex-wrap items-center gap-x-4 gap-y-1 border-y bg-background py-2 text-sm tabular-nums sm:gap-x-6" aria-label="Estimate totals">
      <span>Cost <b>{formatCents(totals.selected.costCents)}</b></span>
      <span>Hours <b>{formatHours(totals.selected.labourHours)}</b></span>
      <span>Sell <b>{formatCents(totals.selected.sellCents)}</b></span>
      <span>Gross margin <b>{formatBp(totals.selected.grossMarginBp)}</b></span>
      <span>Net margin <b>{formatBp(totals.selected.marginBp)}</b></span>
      <span>Tax <b>{formatCents(totals.taxCents)}</b></span>
      <span>Total <b>{formatCents(totals.totalCents)}</b></span>
      <Button variant="outline" size="sm" aria-expanded={checksOpen}
        className={checks.open.some((r) => r.severity === 'warning') ? 'border-amber-400 text-amber-700' : undefined}
        onClick={onChecks}>
        {checks.status === 'ready' ? `Checks (${checks.open.length})` : 'Checks'}
      </Button>
      <Button variant="outline" size="sm" className="ml-auto" aria-expanded={settingsOpen} onClick={onSettings}>
        Settings
      </Button>
      {/* The export is office-only and prices the version on screen, so it carries the version in the link. */}
      {!est.is_template && (
        <Button variant="outline" size="sm" nativeButton={false} render={<a href={`/estimates/${id}/export?version=${version.id}`} download />}>
          Export
        </Button>
      )}
      {/* Always the accepted version with its accepted alternates, whichever version is on screen. */}
      {!est.is_template && (est.status === 'accepted' ? (
        <Button variant="outline" size="sm" nativeButton={false} render={<a href={`/estimates/${id}/bom`} download />}>
          Export BOM
        </Button>
      ) : (
        // The reason sits on a wrapper because a disabled button shows no tooltip.
        <span title="Available once the estimate is accepted">
          <Button variant="outline" size="sm" disabled aria-description="Available once the estimate is accepted">
            Export BOM
          </Button>
        </span>
      ))}
    </div>
  )
}
