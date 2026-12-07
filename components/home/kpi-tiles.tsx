'use client'
// The office home's four number tiles (the mockup's .kpi row): big figure, a line under it, a trend where the data has
// one. Each figure links to the page it comes from. Office only; money never reaches a crew screen.
import { cn } from 'cn'
import { Clock, FileText, Package, TriangleAlert } from 'lucide-react'
import Link from 'next/link'
import type { ReactNode } from 'react'
import { Sparkline, type SparkPoint } from '@/components/home/sparkline'
import { useDashboard } from '@/components/home/widgets/use-dashboard'
import { useOfficeHome } from '@/components/home/widgets/use-office-home'
import { CARD } from '@/components/ui/studio-page'
import { formatCentsShort } from '@/lib/dashboard'
import { formatDayShort, isOpenBid, openProblems, sentByWeek, thisWeek } from '@/lib/home'

const hours = (h: number) => `${Math.round(h)} h`
const back = <T,>(list: T[], n: number): T | undefined => list[list.length - n] // not .at(): older iPad Safari
const weekOf = (week: string) => `Week of ${formatDayShort(week)}`

function Tile({ id, label, icon, href, value, detail, spark }: {
  id: string; label: string; icon: ReactNode; href: string; value: string | null; detail: ReactNode; spark?: ReactNode
}) {
  return (
    <div data-tile={id} className={cn(CARD, 'flex min-w-0 flex-col gap-1 px-4 py-3.5')}>
      <div className="flex flex-wrap items-end justify-between gap-x-2 gap-y-1">
        <Link href={href} className="group flex min-w-0 flex-col gap-0.5 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11">
          <span className="flex items-center gap-1.5 text-xs font-medium text-ink-muted max-md:text-base [&>svg]:size-3.5">{icon}{label}</span>
          {value === null
            ? <span className="h-8 w-20 animate-pulse rounded-md bg-sunken" aria-label="Loading" />
            : <span className="text-[26px] leading-[1.15] font-semibold tracking-[-.02em] text-ink tabular-nums group-hover:underline">{value}</span>}
        </Link>
        {spark}
      </div>
      <p className="text-xs text-ink-muted max-md:text-base">{detail}</p>
    </div>
  )
}

export function KpiTiles() {
  const dash = useDashboard()
  const home = useOfficeHome((d) => d)
  const now = new Date()
  const d = dash.data, h = home.data
  const failed = (q: { isError: boolean }) => (q.isError ? 'Couldn’t load' : '')

  const backlogCents = d?.backlog.reduce((a, r) => a + r.cents, 0) ?? 0
  const weekly = d?.weekly ?? []
  const thisWk = back(weekly, 1)?.hours ?? 0, lastWk = back(weekly, 2)?.hours ?? 0
  const open = h?.estimates.filter(isOpenBid) ?? []
  const sent = h ? sentByWeek(h.proposals, now) : []
  const problems = h ? openProblems(h.problems) : []
  const blocking = problems.filter((p) => p.blocksWork).length

  const hoursPoints: SparkPoint[] = weekly.map((w) => ({ label: weekOf(w.week), value: w.hours }))
  const sentPoints: SparkPoint[] = sent.map((w) => ({ label: weekOf(w.week), value: w.count }))

  return (
    <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4" data-kpi-tiles>
      <Tile id="backlog" label="Backlog" icon={<Package aria-hidden />} href="/costs?tab=wip"
        value={d ? formatCentsShort(backlogCents) : dash.isError ? '—' : null}
        detail={failed(dash) || (d && `${d.backlog.length} active ${d.backlog.length === 1 ? 'job' : 'jobs'} left to earn`)} />
      <Tile id="proposals" label="Proposals out" icon={<FileText aria-hidden />} href="/estimates"
        value={h ? formatCentsShort(thisWeek(h.estimates, now).openBidsCents) : home.isError ? '—' : null}
        detail={failed(home) || (h && `${open.length} out · ${back(sent, 1)?.count ?? 0} sent this week`)}
        spark={h && <Sparkline name="Proposals sent" points={sentPoints} format={(n) => `${n} sent`} />} />
      <Tile id="hours" label="Crew hours this week" icon={<Clock aria-hidden />} href="/time"
        value={d ? hours(thisWk) : dash.isError ? '—' : null}
        detail={failed(dash) || (d && `${hours(lastWk)} last week`)}
        spark={d && <Sparkline name="Crew hours" points={hoursPoints} format={hours} tone="prog" />} />
      <Tile id="problems" label="Open problems" icon={<TriangleAlert aria-hidden />} href="/roadblocks?kind=problem"
        value={h ? String(problems.length) : home.isError ? '—' : null}
        detail={failed(home) || (h && (blocking ? <><b className="font-semibold text-status-block-ink">{blocking} {blocking === 1 ? 'blocks' : 'block'} work</b></> : 'None blocking work'))} />
    </div>
  )
}
