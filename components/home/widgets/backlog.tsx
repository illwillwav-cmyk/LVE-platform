'use client'
// Office home widget: Backlog by job, what each active job has left to earn, as bars. Office only.
import { cn } from 'cn'
import Link from 'next/link'
import { useState } from 'react'
import { CONTROL, PlaceholderRows } from '@/components/home/widgets/placeholder-rows'
import { useDashboard } from '@/components/home/widgets/use-dashboard'
import { LoadError } from '@/components/load-error'
import { Button } from '@/components/ui/button'
import { CARD_BODY, StudioCard } from '@/components/ui/studio-page'
import { formatCentsShort } from '@/lib/dashboard'

const TOP = 6
const TONES = ['bg-navy', 'bg-navy-d', 'bg-status-done', 'bg-status-review']

export function BacklogWidget() {
  const q = useDashboard()
  const [all, setAll] = useState(false)
  const rows = q.data?.backlog
  const max = rows?.[0]?.cents ?? 1
  const total = rows?.reduce((a, r) => a + r.cents, 0) ?? 0
  return (
    <StudioCard title="Backlog by job" className="h-full" actions={rows && <span className="text-ink-muted tabular-nums max-md:text-base">{formatCentsShort(total)}</span>}>
      <div className={cn(CARD_BODY, 'flex flex-col gap-3')}>
        {q.isPending ? <PlaceholderRows count={3} /> : q.isError || !rows ? <LoadError what="the backlog" onRetry={() => q.refetch()} />
          : rows.length === 0 ? <p className="text-sm text-ink-muted max-md:text-base">No active job has work left to earn.</p> : (
            <>
              <ul className="flex flex-col gap-1">
                {(all ? rows : rows.slice(0, TOP)).map((r, i) => (
                  <li key={r.jobId} data-backlog-job={r.label}>
                    <Link href={`/jobs/${r.jobId}?tab=costs`} className="flex flex-col gap-1 rounded-md py-1 hover:bg-sunken pointer-coarse:min-h-11">
                      <span className="flex items-baseline justify-between gap-2 text-[13px] max-md:text-base">
                        <span className="min-w-0 truncate text-ink">{r.label}</span>
                        <b className="font-semibold text-ink tabular-nums">{formatCentsShort(r.cents)}</b>
                      </span>
                      <span aria-hidden className="h-1.5 overflow-hidden rounded-[3px] bg-line2">
                        <span className={cn('block h-full', TONES[i % TONES.length])} style={{ width: `${(r.cents / max) * 100}%` }} />
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
              {rows.length > TOP && !all && <Button variant="ghost" size="sm" className={`${CONTROL} self-end max-md:text-base pointer-coarse:min-h-11!`} onClick={() => setAll(true)}>Show all ({rows.length})</Button>}
              <p className="text-xs text-ink-muted max-md:text-base">Each job’s value less what it has earned so far, as on Job costs.</p>
            </>
          )}
      </div>
    </StudioCard>
  )
}
