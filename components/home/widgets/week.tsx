'use client'
// Office home widget: This week, moved from app/(app)/page.tsx.
import { useQuery } from '@tanstack/react-query'
import { PlaceholderRows } from '@/components/home/widgets/placeholder-rows'
import { LoadError } from '@/components/load-error'
import { thisWeek, type HomeEstimateRow } from '@/lib/home'
import { formatCents } from '@/lib/money'
import { fetchAll } from '@/lib/paging'
import { createClient } from '@/lib/supabase/client'

export function WeekWidget() {
  const weekQuery = useQuery({
    queryKey: ['home', 'office', 'this-week'],
    refetchInterval: 30_000,
    queryFn: async () => {
      const db = createClient()
      const estimates = await fetchAll((from, to) =>
        db
          .from('estimates')
          .select('id, estimate_number, title, status, is_template, is_project, parent_estimate_id, current_version_id, bid_due_date, value_cents, accepted_at, created_at')
          .eq('is_template', false)
          .order('id')
          .range(from, to),
      )
      return thisWeek(estimates as HomeEstimateRow[], new Date())
    },
  })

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
