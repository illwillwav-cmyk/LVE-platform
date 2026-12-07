'use client'
// Office home widget: Today's problems, the open problems on active jobs (the mockup's Problems card).
import { cn } from 'cn'
import { CircleSlash, TriangleAlert } from 'lucide-react'
import Link from 'next/link'
import { useId, useState } from 'react'
import { PlaceholderRows } from '@/components/home/widgets/placeholder-rows'
import { useOfficeHome } from '@/components/home/widgets/use-office-home'
import { LoadError } from '@/components/load-error'
import { useNow } from '@/components/tech/check-in-card'
import { Button, buttonVariants } from '@/components/ui/button'
import { STATUS_EDGE, StatusChip } from '@/components/ui/status-chip'
import { CARD_BAR, CARD_BODY, CARD_FRAME, CARD_HEAD, CARD_PILL, CARD_ROW, CARD_ROWS } from '@/components/ui/studio-page'
import { agoLabel, HOME_CAP, openProblems } from '@/lib/home'

const ROW_ACTION = buttonVariants({ size: 'sm', variant: 'outline', className: 'shrink-0 max-md:text-base max-lg:min-h-11! pointer-coarse:min-h-11!' })

export function ProblemsWidget() {
  const id = useId()
  const now = useNow()
  const q = useOfficeHome((d) => openProblems(d.problems))
  const [showAll, setShowAll] = useState(false)
  const blocking = q.data?.filter((p) => p.blocksWork).length ?? 0
  return (
    // Problems used to sit in To do ("Needs you today"); the hidden words keep this region found by that name too.
    <section aria-labelledby={`${id} ${id}-also`} className={cn(CARD_FRAME, 'h-full')} data-problems>
      <span id={`${id}-also`} hidden>needs you today</span>
      <div className={CARD_BAR}>
        <h2 id={id} className={CARD_HEAD}>Today’s problems</h2>
        {q.data && <span className={CARD_PILL}>{q.data.length}</span>}
        {blocking > 0 && (
          <StatusChip tone="block" icon={<CircleSlash aria-hidden />} className="ml-auto max-md:text-base">{blocking} {blocking === 1 ? 'blocks' : 'block'} work</StatusChip>
        )}
      </div>
      {q.isPending ? <div className={CARD_BODY}><PlaceholderRows count={3} /></div>
        : q.isError ? <div className={CARD_BODY}><LoadError what="today’s problems" onRetry={() => q.refetch()} /></div>
          : q.data.length === 0 ? <p className={cn(CARD_BODY, 'text-sm text-ink-muted max-md:text-base')}>No open problems. Crews are clear.</p> : (
            <ul className={CARD_ROWS}>
              {(showAll ? q.data : q.data.slice(0, HOME_CAP)).map((p) => (
                <li key={p.id} className={cn(CARD_ROW, 'flex-wrap border-l-[3px] sm:flex-nowrap', STATUS_EDGE[p.blocksWork ? 'block' : 'prog'])}>
                  <span aria-hidden className={cn('grid size-[30px] shrink-0 place-items-center rounded-lg [&>svg]:size-4',
                    p.blocksWork ? 'bg-status-block-50 text-status-block-ink' : 'bg-status-prog-50 text-status-prog-ink')}>
                    {p.blocksWork ? <CircleSlash /> : <TriangleAlert />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[13.5px] font-semibold break-words text-ink max-md:text-base">{p.reason}</p>
                    <p className="truncate text-xs text-ink-muted max-md:text-base">{p.label}</p>
                  </div>
                  {p.blocksWork && <StatusChip tone="block" className="max-md:text-base">Blocks work</StatusChip>}
                  <span className="text-xs whitespace-nowrap text-ink-muted max-md:text-base">{agoLabel(p.at, now)}</span>
                  <Link href={p.href} className={ROW_ACTION}>Open</Link>
                </li>
              ))}
            </ul>
          )}
      {q.data && q.data.length > HOME_CAP && !showAll && (
        <Button variant="ghost" size="sm" className="m-2 self-end max-md:text-base max-lg:min-h-11! pointer-coarse:min-h-11!" onClick={() => setShowAll(true)}>
          Show all ({q.data.length})
        </Button>
      )}
    </section>
  )
}
