'use client'
// Office home widget: This week, moved from app/(app)/page.tsx.
import { PlaceholderRows } from '@/components/home/widgets/placeholder-rows'
import { useOfficeHome } from '@/components/home/widgets/use-office-home'
import { LoadError } from '@/components/load-error'
import { thisWeek } from '@/lib/home'
import { formatCents } from '@/lib/money'

export function WeekWidget() {
  const weekQuery = useOfficeHome((d) => thisWeek(d.estimates, new Date()))

  return (
    <section aria-labelledby="week-heading" className="flex h-full flex-col gap-2 rounded-lg border p-4">
      <h2 id="week-heading" className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
        This week
      </h2>
      {weekQuery.isPending ? (
        <PlaceholderRows count={1} />
      ) : weekQuery.isError ? (
        <LoadError what="this week’s totals" onRetry={() => weekQuery.refetch()} />
      ) : (
        <p className="text-sm tabular-nums">
          Open bids <strong>{formatCents(weekQuery.data.openBidsCents)}</strong>
          {' · '}
          Won this week <strong>{formatCents(weekQuery.data.wonThisWeekCents)}</strong>
        </p>
      )}
    </section>
  )
}
