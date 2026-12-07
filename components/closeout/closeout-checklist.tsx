'use client'

import { cn } from 'cn'
import { Check } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { closeoutRows, type CloseoutData, type CloseoutRowKind } from '@/lib/closeout'

// The four closeout rows. `onAction` is left out (or returns false for a kind) where that screen offers no action.
// Crew-safe: no money, nothing from lib/jobs.
export function CloseoutChecklist({ data, onAction, canAct = () => true, className }: {
  data: CloseoutData; onAction?(kind: CloseoutRowKind): void; canAct?(kind: CloseoutRowKind): boolean; className?: string
}) {
  return (
    <ol className={cn('flex flex-col divide-y rounded-lg border', className)}>
      {closeoutRows(data).map((r) => (
        // The mockup's .chk: a 52 px hairline row, a 24 px box (filled green with a tick when done), the label and its detail.
        <li key={r.kind} className="flex min-h-[52px] flex-wrap items-center gap-3 px-4 py-2">
          <span aria-hidden className={cn('grid size-6 shrink-0 place-items-center rounded-md border-[1.5px]', r.done ? 'border-status-done bg-status-done text-white' : 'border-line bg-surface')}>
            {r.done && <Check className="size-4" strokeWidth={3} />}
          </span>
          <div className="flex min-w-0 flex-1 basis-40 flex-col">
            <span className="font-medium break-words text-ink md:text-[13px]">
              {r.label}
              <span className="sr-only">{r.done ? ': Done' : ': Open'}</span>
            </span>
            <span className="text-base break-words text-ink-muted md:text-xs">{r.done ? r.detail : `Open · ${r.detail}`}</span>
          </div>
          {!r.done && r.action && onAction && canAct(r.kind) && (
            <Button type="button" variant="outline" className="h-11 px-4 text-base md:h-8 md:text-sm md:pointer-coarse:h-11" onClick={() => onAction(r.kind)}>
              {r.action}
            </Button>
          )}
        </li>
      ))}
    </ol>
  )
}
