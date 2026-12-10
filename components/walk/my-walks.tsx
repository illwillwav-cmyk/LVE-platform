'use client'

// Crew-safe: the walks assigned to me (or to the person viewed as), on the office, supervisor and tech home screens.
// Nothing shows when there are none.
import { useQuery } from '@tanstack/react-query'
import { Camera, ChevronRight } from 'lucide-react'
import Link from 'next/link'
import { WalkStatusChip } from '@/components/walk/job-walk-list'
import { CARD_ROW, CARD_ROWS, StudioCard } from '@/components/ui/studio-page'
import { PHOENIX } from '@/lib/az-clock'
import { fetchMyWalks, myWalksKey, type JobWalkRow } from '@/lib/job-walks'
import { createClient } from '@/lib/supabase/client'

const whenFmt = new Intl.DateTimeFormat('en-US', { timeZone: PHOENIX, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
const dayFmt = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' })

// "Tue, Dec 9, 9:00 AM" when booked; else the walk's day (a calendar date, so no time zone shift).
export const walkWhen = (w: Pick<JobWalkRow, 'visit_starts_at' | 'walk_date'>) =>
  w.visit_starts_at ? whenFmt.format(new Date(w.visit_starts_at)) : dayFmt.format(new Date(`${w.walk_date}T00:00:00Z`))

export function MyWalks({ userId, basePath, className }: { userId: string | undefined; basePath: '/walks' | '/field/walks' | '/my/walks'; className?: string }) {
  const load = useQuery({ queryKey: myWalksKey(userId ?? ''), queryFn: () => fetchMyWalks(createClient(), userId!), enabled: !!userId, staleTime: 30_000 })
  if (!load.data?.length) return null
  return (
    <div className={className}>
      <StudioCard title="My job walks" count={load.data.length}>
        <ul className={CARD_ROWS}>
          {load.data.map((w) => (
            <li key={w.id}>
              <Link href={`${basePath}/${w.id}`} className={`${CARD_ROW} min-h-11 hover:bg-sunken max-sm:text-base`}>
                <Camera className="size-4 shrink-0 text-status-review-ink" aria-hidden />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate font-semibold">{w.site_address || w.customer_name || w.title}</span>
                  <span className="truncate text-sm text-ink-muted max-sm:text-base">{walkWhen(w)}{w.title && (w.site_address || w.customer_name) ? ` · ${w.title}` : ''}</span>
                </span>
                <WalkStatusChip status={w.status} className="shrink-0 max-sm:hidden" />
                <ChevronRight className="size-4 shrink-0 text-ink-muted" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      </StudioCard>
    </div>
  )
}
