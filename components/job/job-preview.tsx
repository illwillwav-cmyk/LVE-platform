import { ArrowRight, CircleCheck, CircleDot, CircleSlash } from 'lucide-react'
import Link from 'next/link'
import { buttonVariants } from '@/components/ui/button'
import { StatusChip } from '@/components/ui/status-chip'
import { CARD_BAR, CARD_BODY, CARD_FRAME, TOUCH } from '@/components/ui/studio-page'
import { jobLabel } from '@/lib/job-common'
import { JOB_STATUSES, jobStatusTone, type JobListRow, type JobStatus } from '@/lib/jobs'
import type { BoardRow } from '@/lib/jobs-board'
import { formatCents } from '@/lib/money'

const ICON = { active: CircleDot, complete: CircleCheck, cancelled: CircleSlash } as const

// A job's status: its colour, an icon and the word.
export function JobStatusChip({ status }: { status: JobStatus }) {
  const Icon = ICON[status] ?? CircleDot
  return <StatusChip tone={jobStatusTone(status)} icon={<Icon aria-hidden />}>{JOB_STATUSES.find((s) => s.id === status)?.label ?? status}</StatusChip>
}

// "Today", "Tomorrow" or "Thu Dec 10", on the Phoenix calendar.
export function visitDay(iso: string, now: Date): string {
  const key = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'America/Phoenix' })
  const day = key(new Date(iso))
  if (day === key(now)) return 'Today'
  if (day === key(new Date(now.getTime() + 86_400_000))) return 'Tomorrow'
  return new Date(iso).toLocaleDateString('en-US', { timeZone: 'America/Phoenix', weekday: 'short', month: 'short', day: 'numeric' }).replace(',', '')
}

// The Jobs list's side panel (desktop only): the selected row, from what the list already loaded. Fetches nothing.
export function JobPreview({ job, board, now = new Date() }: { job: JobListRow; board?: BoardRow; now?: Date }) {
  const h = job.status === 'active' ? board?.health : null
  const hours = board && board.bidHours > 0
  return (
    <aside aria-label="Job preview" className={`${CARD_FRAME} self-start lg:sticky lg:top-6`}>
      <div className={CARD_BAR}>
        <span className="font-mono text-[13px] font-semibold text-ink">{jobLabel(job.job_number, job.phase_no)}</span>
        <span className="ml-auto">{h ? <StatusChip tone={h.tone}>{h.word}</StatusChip> : <JobStatusChip status={job.status} />}</span>
      </div>
      <div className={`${CARD_BODY} flex flex-col gap-3.5`}>
        <div>
          <h2 className="text-[17px] leading-snug font-bold tracking-[-.01em] break-words text-ink">{job.title}</h2>
          <p className="mt-0.5 text-[13px] break-words text-ink-muted">{[job.customer_name, job.pm && `PM ${job.pm.full_name}`].filter(Boolean).join(' · ')}</p>
        </div>
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3.5 gap-y-1.5 text-[13px] [&_dd]:text-right [&_dd]:font-medium [&_dd]:text-ink [&_dt]:text-ink-muted">
          {!!board?.valueCents && <><dt>Contract</dt><dd className="tabular-nums">{formatCents(board.valueCents).replace(/\.00$/, '')}</dd></>}
          {board && <><dt>Phase</dt><dd className="break-words">{board.phase ?? JOB_STATUSES.find((s) => s.id === job.status)?.label}</dd></>}
          {board?.nextVisit && <><dt>Next visit</dt><dd className="break-words">{[visitDay(board.nextVisit.at, now), board.nextVisit.crew.join(', ') || 'No crew'].join(' · ')}</dd></>}
          {hours && (
            <>
              <dt>Labor</dt><dd className="tabular-nums">{Math.round(board.usedHours)} / {Math.round(board.bidHours)} h ({Math.round((board.usedHours / board.bidHours) * 100)}%)</dd>
              <dt>Earned</dt><dd className="tabular-nums">{Math.round(board.earnedHours)} h</dd>
            </>
          )}
          <dt>Tasks</dt><dd className="tabular-nums">{job.openTasks} open {job.openTasks === 1 ? 'task' : 'tasks'}</dd>
        </dl>
        {!!board?.sectionPct.length && (
          <div className="flex flex-col gap-2">
            <div className="text-xs font-semibold tracking-[.06em] text-ink-muted uppercase">Progress by system</div>
            {board.sectionPct.map((s, i) => (
              <div key={`${s.name}${i}`} className="grid grid-cols-[minmax(0,6.5rem)_minmax(0,1fr)_2.5rem] items-center gap-2 text-[13px]">
                <span className="truncate text-ink2">{s.name}</span>
                <span className="h-1.5 overflow-hidden rounded-full bg-sunken"><i className={`block h-full ${s.blocked ? 'bg-status-block' : 'bg-navy'}`} style={{ width: `${Math.round(s.pct * 100)}%` }} /></span>
                <span className="text-right tabular-nums">{Math.round(s.pct * 100)}%</span>
              </div>
            ))}
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          <Link data-slot="button" href={`/jobs/${job.id}`} className={`${buttonVariants()} ${TOUCH}`}>Open job<ArrowRight aria-hidden /></Link>
          <Link data-slot="button" href={`/jobs/${job.id}?tab=plans`} className={`${buttonVariants({ variant: 'outline' })} ${TOUCH}`}>Plans</Link>
        </div>
      </div>
    </aside>
  )
}
