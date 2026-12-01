'use client'
// Office home widget: four money figures. Office only; nothing here reaches a crew screen.
import Link from 'next/link'
import { CARD, HEADING, PlaceholderRows } from '@/components/home/widgets/placeholder-rows'
import { useDashboard } from '@/components/home/widgets/use-dashboard'
import { LoadError } from '@/components/load-error'
import { formatCents } from '@/lib/money'

export function MoneyWidget() {
  const q = useDashboard()
  const m = q.data?.money
  const figures: [string, string, string][] = m ? [
    ['Open estimates', formatCents(m.openEstimatesCents), '/estimates'],
    ['Won this month', formatCents(m.wonThisMonthCents), '/estimates'],
    ['Work in progress', formatCents(m.wipCents), '/costs?tab=wip'],
    ['Billed', formatCents(m.billedCents), '/costs?tab=wip'],
    ['Earned, not billed (per job)', formatCents(m.unbilledCents), '/costs?tab=wip'],
  ] : []
  return (
    <section aria-labelledby="money-heading" className={CARD}>
      <h2 id="money-heading" className={HEADING}>Money summary</h2>
      {q.isPending ? <PlaceholderRows count={2} /> : q.isError || !m ? <LoadError what="money figures" onRetry={() => q.refetch()} /> : (
        <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
          {figures.map(([label, value, href]) => (
            <div key={label} className="flex flex-col">
              <dt className="text-muted-foreground"><Link href={href} className="underline-offset-2 hover:underline">{label}</Link></dt>
              <dd className="text-base font-semibold tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
      )}
      <p className="text-xs text-muted-foreground">Work in progress is earned on active jobs, as on Job costs; earned, not billed adds what each job has earned beyond what it has billed.</p>
    </section>
  )
}
