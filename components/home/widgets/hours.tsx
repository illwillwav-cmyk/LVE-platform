'use client'
// Office home widget: hours per person this week and last week, with a mark at the overtime line (Field rules, 40 by default).
import { hrs } from '@/components/home/widgets/labor'
import { PlaceholderRows } from '@/components/home/widgets/placeholder-rows'
import { useDashboard } from '@/components/home/widgets/use-dashboard'
import { LoadError } from '@/components/load-error'
import { CARD_BODY, StudioCard } from '@/components/ui/studio-page'
import { OVERTIME_HOURS } from '@/lib/dashboard'

function Bar({ hours, scale, tone, label, line }: { hours: number; scale: number; tone: string; label: string; line: number }) {
  return (
    <div className="flex items-center gap-2 text-xs tabular-nums">
      <span className="w-16 shrink-0 text-muted-foreground">{label}</span>
      <div aria-hidden className="relative h-3 min-w-0 flex-1 rounded bg-muted">
        <div className={`h-full rounded ${tone}`} style={{ width: `${(Math.min(hours, scale) / scale) * 100}%` }} />
        <div className="absolute inset-y-[-2px] w-px bg-foreground/60" style={{ left: `${(line / scale) * 100}%` }} />
      </div>
      <span className="w-14 shrink-0 text-right">{hrs(hours)}</span>
    </div>
  )
}

export function HoursWidget() {
  const q = useDashboard()
  const people = q.data?.hours
  const line = q.data?.overtimeAfter ?? OVERTIME_HOURS
  const scale = Math.max(line * 1.25, ...(people ?? []).flatMap((p) => [p.thisWeek, p.lastWeek]))
  return (
    <StudioCard title="Hours by tech" className="h-full">
      <div className={`${CARD_BODY} flex flex-col gap-3`}>
      {q.isPending ? <PlaceholderRows count={2} /> : q.isError || !people ? <LoadError what="hours" onRetry={() => q.refetch()} /> :
        people.length === 0 ? <p className="text-sm text-muted-foreground">No time logged this week or last.</p> : (
          <ul className="flex flex-col gap-3 text-sm">
            {people.map((p) => (
              <li key={p.userId} className="flex flex-col gap-1" data-hours-person={p.name}>
                <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                  <span className="font-medium">{p.name}</span>
                  {p.overtime && <span className="text-xs font-semibold text-destructive">Overtime</span>}
                </div>
                <Bar line={line} label="This week" hours={p.thisWeek} scale={scale} tone={p.overtime ? 'bg-destructive' : 'bg-primary'} />
                <Bar line={line} label="Last week" hours={p.lastWeek} scale={scale} tone="bg-muted-foreground/50" />
              </li>
            ))}
          </ul>
        )}
      <p className="text-xs text-muted-foreground">The line marks {line} hours.</p>
      </div>
    </StudioCard>
  )
}
