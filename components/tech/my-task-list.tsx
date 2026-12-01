import Link from 'next/link'
import { shortDay } from '@/components/tech/my-requests'
import { jobLabel } from '@/lib/job-common'
import { TASK_STATUSES } from '@/lib/tasks'
import type { MyTaskRow } from '@/lib/tech'

// "1 Nov", from a YYYY-MM-DD date on this device's calendar.
const dayMonth = (day: string) => new Date(`${day}T00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })

// The tech's open tasks on every job, in the order of myTaskList. A row opens its job; a status is changed there.
export function MyTaskList({ rows }: { rows: MyTaskRow[] }) {
  if (rows.length === 0) return <p className="text-muted-foreground">Nothing to do right now.</p>
  return (
    <ul className="flex flex-col">
      {rows.map((t) => (
        <li key={t.id} className="border-b">
          <Link href={`/my/jobs/${t.jobId}`} className="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1 py-2 hover:bg-muted">
            <span className="min-w-0 basis-full font-medium break-words">{t.title}</span>
            <span className="font-mono text-muted-foreground">{jobLabel(t.jobNumber, t.jobPhase)}</span>
            {t.when === 'overdue' ? <span className="font-medium text-destructive">Overdue · {dayMonth(t.due_date!)}</span>
              : t.when === 'today' ? <span className="font-medium">Today</span>
              : t.due_date && <span className="text-muted-foreground">{shortDay(t.due_date)}</span>}
            <span className="text-muted-foreground">{TASK_STATUSES.find((s) => s.id === t.status)?.label ?? t.status}</span>
          </Link>
        </li>
      ))}
    </ul>
  )
}
