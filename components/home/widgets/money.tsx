'use client'
// Office home widget: four money figures. Office only; nothing here reaches a crew screen.
import Link from 'next/link'
import { PlaceholderRows } from '@/components/home/widgets/placeholder-rows'
import { useDashboard } from '@/components/home/widgets/use-dashboard'
import { LoadError } from '@/components/load-error'
import { CARD_BODY, StudioCard } from '@/components/ui/studio-page'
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
    <StudioCard title="Money summary" className="h-full">
      <div className={`${CARD_BODY} flex flex-col gap-3`}>
      {q.isPending ? <PlaceholderRows count={2} /> : q.isError || !m ? <LoadError what="money figures" onRetry={() => q.refetch()} /> : (
        <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
          {figures.map(([label, value, href]) => (
            <div key={label} className="flex flex-col">
              <dt className="text-muted-foreground"><Link href={href} className="inline-flex items-center underline-offset-2 hover:underline max-lg:min-h-11! pointer-coarse:min-h-11!">{label}</Link></dt>
              <dd className="text-base font-semibold tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
      )}
      <p className="text-xs text-muted-foreground">Work in progress is earned on active jobs, as on Job costs; earned, not billed adds what each job has earned beyond what it has billed.</p>
      </div>
    </StudioCard>
  )
}
