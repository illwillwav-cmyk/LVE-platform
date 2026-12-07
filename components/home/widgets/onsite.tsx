'use client'
// Office home widget: Crews on site (was On site now): who is checked in, on which job, since when; Blocked when the
// task they checked in on is blocked.
import { cn } from 'cn'
import Link from 'next/link'
import { PlaceholderRows } from '@/components/home/widgets/placeholder-rows'
import { useOfficeHome } from '@/components/home/widgets/use-office-home'
import { LoadError } from '@/components/load-error'
import { StatusChip } from '@/components/ui/status-chip'
import { CARD_BODY, CARD_ROW, CARD_ROWS, StudioCard } from '@/components/ui/studio-page'
import { onSiteNow } from '@/lib/home'

export function OnSiteWidget() {
  const q = useOfficeHome((d) => ({
    people: onSiteNow(d.openEntries, d.profiles, new Date()),
    crew: d.profiles.filter((p) => p.role === 'tech' || p.role === 'supervisor').length,
  }))
  return (
    <StudioCard title="Crews on site" count={q.data && `${q.data.people.length} of ${q.data.crew}`} className="h-full">
      {q.isPending ? <div className={CARD_BODY}><PlaceholderRows count={2} /></div>
        : q.isError ? <div className={CARD_BODY}><LoadError what="who is on site" onRetry={() => q.refetch()} /></div>
          : q.data.people.length === 0 ? <p className={cn(CARD_BODY, 'text-sm text-ink-muted max-md:text-base')}>No one checked in right now.</p> : (
            <ul className={CARD_ROWS}>
              {q.data.people.map((p) => (
                <li key={`${p.userId}-${p.since}`}>
                  <Link href={`/jobs/${p.jobId}`} className={cn(CARD_ROW, 'min-h-11 hover:bg-sunken focus-visible:bg-sunken focus-visible:outline-none')}>
                    <span aria-hidden className="grid size-7 shrink-0 place-items-center rounded-full bg-navy-100 text-[11px] font-semibold text-navy">{p.initials}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13.5px] font-semibold text-ink max-md:text-base">{p.name}</span>
                      <span className="block truncate text-xs text-ink-muted max-md:text-base">{p.job} · since {p.since}</span>
                    </span>
                    {p.blocked
                      ? <StatusChip tone="block" className="max-md:text-base">Blocked</StatusChip>
                      : <StatusChip tone="done" className="max-md:text-base">On site</StatusChip>}
                  </Link>
                </li>
              ))}
            </ul>
          )}
    </StudioCard>
  )
}
