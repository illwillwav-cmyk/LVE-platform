'use client'
// Office home widget: This week, moved from app/(app)/page.tsx.
import { PlaceholderRows } from '@/components/home/widgets/placeholder-rows'
import { useOfficeHome } from '@/components/home/widgets/use-office-home'
import { LoadError } from '@/components/load-error'
import { CARD_BODY, StudioCard } from '@/components/ui/studio-page'
import { thisWeek } from '@/lib/home'
import { formatCents } from '@/lib/money'

export function WeekWidget() {
  const weekQuery = useOfficeHome((d) => thisWeek(d.estimates, new Date()))

  return (
    <StudioCard title="This week" className="h-full">
      <div className={`${CARD_BODY} flex flex-col gap-3`}>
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
      </div>
    </StudioCard>
  )
}
