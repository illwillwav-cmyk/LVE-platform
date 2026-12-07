'use client'
// Office home widget: gross and net margin, sell-weighted, for open quotes, this month's wins and recently finished jobs.
// Office only; nothing here reaches a crew screen.
import Link from 'next/link'
import { PlaceholderRows } from '@/components/home/widgets/placeholder-rows'
import { useDashboard } from '@/components/home/widgets/use-dashboard'
import { LoadError } from '@/components/load-error'
import { CARD_BODY, StudioCard } from '@/components/ui/studio-page'
import type { MarginGroup } from '@/lib/dashboard'
import { formatBp } from '@/lib/money'

const pct = (bp: number | null) => (bp === null ? '—' : formatBp(bp))

export function MarginsWidget() {
  const q = useDashboard()
  const m = q.data?.margins
  const rows: [string, string, MarginGroup][] = m ? [
    ['Open quotes', '/estimates', m.open],
    ['Won this month', '/estimates', m.won],
    ['Finished jobs, last 90 days', '/costs', m.finished],
  ] : []
  return (
    <StudioCard title="Margins" className="h-full">
      <div className={`${CARD_BODY} flex flex-col gap-3`}>
      {q.isPending ? <PlaceholderRows count={2} /> : q.isError || !m ? <LoadError what="margins" onRetry={() => q.refetch()} /> : (
        <table className="w-full text-sm tabular-nums">
          <thead>
            <tr className="text-left text-muted-foreground">
              <th className="py-1 font-normal"><span className="sr-only">Group</span></th>
              <th className="py-1 text-right font-normal">Gross margin</th>
              <th className="py-1 pl-2 text-right font-normal">Net margin</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([label, href, g]) => {
              const low = g.netBp !== null && g.netBp < m.floorBp
              return (
                <tr key={label} className="border-t" data-margins={label}>
                  <th scope="row" className="py-1.5 pr-2 text-left font-normal">
                    <Link href={href} className="inline-flex items-center underline-offset-2 hover:underline max-lg:min-h-11! pointer-coarse:min-h-11!">{label}</Link>
                  </th>
                  <td className="text-right font-semibold">{pct(g.grossBp)}</td>
                  <td className={`pl-2 text-right font-semibold ${low ? 'text-destructive' : ''}`}>
                    {pct(g.netBp)}{low && <span className="sr-only"> (below the floor)</span>}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
      {m && <p className="text-xs text-muted-foreground">Gross is before overhead, net after it. Net in red is under the {formatBp(m.floorBp)} margin floor. Quotes are priced as they stand; finished jobs use actual cost.</p>}
      </div>
    </StudioCard>
  )
}
