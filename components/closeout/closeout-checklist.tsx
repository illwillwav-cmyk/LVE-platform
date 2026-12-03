'use client'

import { Check, Circle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { closeoutRows, type CloseoutData, type CloseoutRowKind } from '@/lib/closeout'

// The four closeout rows. `onAction` is left out (or returns false for a kind) where that screen offers no action.
// `mine`: the tech's screen, whose punch row covers only their own items. Crew-safe: no money, nothing from lib/jobs.
export function CloseoutChecklist({ data, onAction, canAct = () => true, mine = false }: {
  data: CloseoutData; onAction?(kind: CloseoutRowKind): void; canAct?(kind: CloseoutRowKind): boolean; mine?: boolean
}) {
  return (
    <ol className="flex flex-col divide-y rounded-lg border">
      {closeoutRows(data, { mine }).map((r) => (
        <li key={r.kind} className="flex flex-wrap items-center gap-3 p-3">
          {r.done
            ? <Check className="size-5 shrink-0 text-green-700" aria-hidden />
            : <Circle className="size-5 shrink-0 text-muted-foreground" aria-hidden />}
          <div className="flex min-w-0 flex-1 basis-40 flex-col">
            <span className="font-medium break-words">
              {r.label}
              <span className="sr-only">{r.done ? ': Done' : ': Open'}</span>
            </span>
            <span className="text-base break-words text-muted-foreground md:text-sm">{r.done ? r.detail : `Open · ${r.detail}`}</span>
          </div>
          {!r.done && r.action && onAction && canAct(r.kind) && (
            <Button type="button" variant="outline" className="h-11 px-4 text-base md:h-8 md:text-sm" onClick={() => onAction(r.kind)}>
              {r.action}
            </Button>
          )}
        </li>
      ))}
    </ol>
  )
}
