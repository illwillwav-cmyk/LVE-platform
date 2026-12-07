import Link from 'next/link'
import { StatusChip } from '@/components/ui/status-chip'
import { CARD_BODY, StudioCard, TOUCH } from '@/components/ui/studio-page'
import { SYSTEM_ICON, type SystemProgress } from '@/lib/job-overview'
import { TASK_STATUSES } from '@/lib/tasks'

const DOT = { done: 'bg-status-done', prog: 'bg-status-prog', todo: 'bg-line', block: 'bg-status-block' } as const
const LEGEND = [['Done', 'bg-status-done'], ['In progress', 'bg-status-prog'], ['Not started', 'bg-line'], ['Blocked', 'bg-status-block']] as const

export function Legend({ items }: { items: readonly (readonly [string, string])[] }) {
  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-1 max-sm:hidden">
      {items.map(([label, c]) => <span key={label} className="inline-flex items-center gap-1.5"><i aria-hidden className={`size-2 rounded-[2px] ${c}`} />{label}</span>)}
    </span>
  )
}

// Each bid section as a system: tasks done, a dot per task, and the tracked progress of up to 4 tasks.
export function ProgressBySystem({ jobId, progress, problems }: {
  jobId: string; progress: SystemProgress[]; problems: { task_id: string | null; reason: string }[]
}) {
  const href = `/jobs/${jobId}?tab=tasks`
  return (
    <StudioCard title="Progress by system" actions={<Legend items={LEGEND} />}>
      {progress.length === 0 ? (
        <div className={`${CARD_BODY} flex flex-col items-start gap-1 text-sm text-ink-muted max-sm:text-base`}>
          <p>No tasks yet. Tasks come from the estimate&apos;s sections when the job is created, or add them on Tasks.</p>
          <Link href={href} className={`inline-flex items-center font-medium text-navy underline underline-offset-2 ${TOUCH}`}>Open Tasks</Link>
        </div>
      ) : (
        // Hairlines between systems: a 1 px gap over the line colour.
        <div className="grid gap-px overflow-hidden rounded-b-[12px] bg-line2 md:grid-cols-2 xl:grid-cols-[repeat(auto-fit,minmax(220px,1fr))]">
          {progress.map((s) => {
            const Icon = SYSTEM_ICON[s.system ?? 'other']
            const problem = s.dots.block > 0 ? problems.find((p) => p.task_id && s.tasks.some((t) => t.id === p.task_id))?.reason : undefined
            return (
              <Link key={s.key} href={href} className={`flex min-w-0 flex-col gap-2.5 bg-surface px-4 py-3.5 hover:bg-sunken/50 focus-visible:outline-2 focus-visible:outline-ring ${TOUCH}`}>
                <span className="flex min-w-0 items-center gap-2 text-[13px] font-semibold text-ink max-sm:text-base">
                  <span className="grid size-7 shrink-0 place-items-center rounded-md bg-navy-50 text-navy"><Icon aria-hidden className="size-4" /></span>
                  <span className="min-w-0 break-words">{s.name}</span>
                  {s.dots.block > 0 && <StatusChip tone="block" className="ml-auto max-w-40 truncate">{problem ?? 'Blocked'}</StatusChip>}
                </span>
                <span className="flex flex-wrap items-baseline gap-x-1.5 text-ink">
                  <b className="text-[26px] leading-none font-bold tabular-nums">{s.done}</b>
                  <span className="text-sm text-ink-muted max-sm:text-base">/ {s.total} tasks done · {Math.round(s.pct * 100)}%</span>
                </span>
                <span aria-hidden className={`flex flex-wrap ${s.total > 40 ? 'gap-0.5' : 'gap-[3px]'}`}>
                  {(['done', 'prog', 'todo', 'block'] as const).flatMap((k) =>
                    Array.from({ length: s.dots[k] }, (_, i) => <i key={`${k}${i}`} className={`${s.total > 40 ? 'size-1.5' : 'size-2.5'} rounded-[2px] ${DOT[k]}`} />))}
                </span>
                {s.tracked.length > 0 ? (
                  <span className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1 text-xs text-ink2 max-sm:text-base">
                    {s.tracked.map((t) => (
                      <span key={t.title} className="contents">
                        <span className="truncate">{t.title}</span>
                        <span className="tabular-nums">{t.done}/{t.total}{t.unit && ` ${t.unit}`}</span>
                        <span className="col-span-2 h-1 overflow-hidden rounded-full bg-sunken">
                          <i className={`block h-full ${t.done >= t.total ? 'bg-status-done' : t.done === 0 ? 'bg-line' : 'bg-navy'}`} style={{ width: `${Math.min(100, (t.done / t.total) * 100)}%` }} />
                        </span>
                      </span>
                    ))}
                  </span>
                ) : (
                  <span className="flex flex-col gap-0.5 text-xs text-ink2 max-sm:text-base">
                    {s.tasks.slice(0, 4).map((t) => (
                      <span key={t.id} className="flex min-w-0 justify-between gap-2">
                        <span className="truncate">{t.title}</span>
                        <span className="shrink-0 text-ink-muted">{TASK_STATUSES.find((x) => x.id === t.status)?.label ?? t.status}</span>
                      </span>
                    ))}
                  </span>
                )}
              </Link>
            )
          })}
        </div>
      )}
    </StudioCard>
  )
}
