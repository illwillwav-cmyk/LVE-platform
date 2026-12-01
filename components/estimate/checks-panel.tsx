'use client'

import { TriangleAlert } from 'lucide-react'
import { LoadError } from '@/components/load-error'
import { Button } from '@/components/ui/button'
import type { Checks } from '@/components/estimate/use-checks'
import type { CheckResult } from '@/lib/checks'

// The open checks, each with what can be done about it; ignored ones sit under a disclosure. Nothing here changes a line.
export function ChecksPanel({ checks, canFix, onFix, onIgnore, onTurnOff, onShowAgain }: {
  checks: Checks
  canFix: (r: CheckResult) => boolean
  onFix: (r: CheckResult) => void
  onIgnore: (r: CheckResult) => void
  onTurnOff: (r: CheckResult) => void
  onShowAgain: (r: CheckResult) => void
}) {
  const ignored = checks.results.filter((r) => r.dismissed)
  return (
    <div className="flex flex-col gap-3 text-sm">
      <h2 className="font-medium">Checks</h2>
      {checks.status === 'loading' && <p className="text-muted-foreground">Checking…</p>}
      {checks.status === 'error' && <LoadError what="the checks" onRetry={checks.retry} />}
      {checks.status === 'ready' && checks.open.length === 0 && <p className="text-muted-foreground">No open checks.</p>}
      <ul className="flex flex-col gap-3">
        {checks.open.map((r) => (
          <li key={r.key} className="flex flex-col gap-1.5 border-b pb-3 last:border-b-0">
            <span className={r.severity === 'warning' ? 'flex gap-1.5 text-amber-700' : 'flex gap-1.5'}>
              {r.severity === 'warning' && <TriangleAlert className="mt-0.5 size-4 shrink-0" />}
              <span>{r.message}</span>
            </span>
            <span className="flex flex-wrap gap-1.5">
              {r.fix && canFix(r) && <Button size="xs" onClick={() => onFix(r)}>Fix</Button>}
              <Button size="xs" variant="outline" onClick={() => onIgnore(r)}>Ignore here</Button>
              <Button size="xs" variant="ghost" onClick={() => onTurnOff(r)}>Turn off for all estimates</Button>
            </span>
          </li>
        ))}
      </ul>
      <details>
        <summary className="cursor-pointer text-muted-foreground">Ignored ({ignored.length})</summary>
        <ul className="mt-2 flex flex-col gap-2">
          {ignored.map((r) => (
            <li key={r.key} className="flex flex-col items-start gap-1">
              <span className="text-muted-foreground">{r.message}</span>
              <Button size="xs" variant="outline" onClick={() => onShowAgain(r)}>Show again</Button>
            </li>
          ))}
        </ul>
      </details>
    </div>
  )
}
