'use client'

// Office only by construction: it shows job_baseline, which a tech cannot read.
import { useQuery } from '@tanstack/react-query'
import Link from 'next/link'
import { LoadError } from '@/components/load-error'
import { percentComplete } from '@/lib/hub'
import { jobLabel } from '@/lib/job-common'
import { formatBp, formatCents, formatHours } from '@/lib/money'
import type { Money } from '@/lib/pricing'
import { fetchProjectJobs, projectJobRollup, projectJobsKey, type ProjectJob } from '@/lib/project'
import { createClient } from '@/lib/supabase/client'

function Cells({ m }: { m: Money }) {
  return (
    <>
      <td className="text-right">{formatHours(m.labourHours)}</td>
      <td className="text-right">{formatCents(m.costCents)}</td>
      <td className="text-right">{formatCents(m.sellCents)}</td>
      <td className="text-right">{formatBp(m.grossMarginBp)}</td>
      <td className="text-right">{formatBp(m.marginBp)}</td>
    </>
  )
}

const pct = (p: number | null) => (p === null ? 'No tasks yet' : `${p}%`)

function Row({ j, cancelled = false }: { j: ProjectJob; cancelled?: boolean }) {
  return (
    <tr className={`border-b ${cancelled ? 'text-muted-foreground' : ''}`}>
      <td className="py-1 font-mono"><Link className="underline" href={`/jobs/${j.id}`}>{jobLabel(j.job_number, j.phase_no)}</Link></td>
      <td className="break-words">{j.title}</td>
      <td className="capitalize">{j.status}</td>
      <td className="text-right">{j.openTasks}</td>
      <Cells m={j.money} />
      <td className="text-right whitespace-nowrap">{pct(percentComplete(j.progress).percent)}</td>
    </tr>
  )
}

export function ProjectJobs({ projectId }: { projectId: string }) {
  const load = useQuery({ queryKey: projectJobsKey(projectId), queryFn: () => fetchProjectJobs(createClient(), projectId) })
  if (!load.data) return load.isError ? <LoadError what="the project’s jobs" onRetry={() => load.refetch()} /> : <p className="text-sm text-muted-foreground">Loading…</p>
  if (load.data.length === 0) return <p className="text-sm text-muted-foreground">No phase has been accepted yet.</p>
  const { live, cancelled, total } = projectJobRollup(load.data)
  return (
    <div className="flex flex-col gap-2">
      <h2 className="font-medium">Accepted bid by phase: each phase’s budget is frozen when its job is created</h2>
      <div className="overflow-x-auto">
        <table className="w-full text-sm tabular-nums [&_td]:px-1.5 [&_th]:px-1.5">
          <thead>
            <tr className="border-b text-left whitespace-nowrap text-muted-foreground">
              <th className="py-1">Job</th><th>Title</th><th>Status</th><th className="text-right">Open tasks</th>
              <th className="text-right">Hours</th><th className="text-right">Cost</th><th className="text-right">Sell</th><th className="text-right">Gross margin</th><th className="text-right">Net margin</th><th className="text-right">Complete</th>
            </tr>
          </thead>
          <tbody>
            {live.map((j) => <Row key={j.id} j={j} />)}
          </tbody>
          <tfoot>
            <tr className="font-medium">
              <td className="py-1" colSpan={4}>Total</td>
              <Cells m={total} />
              <td className="text-right whitespace-nowrap">{pct(percentComplete(live.flatMap((j) => j.progress)).percent)}</td>
            </tr>
            {cancelled.length > 0 && (
              <tr><td colSpan={10} className="pt-3 text-muted-foreground">Cancelled (not in the total)</td></tr>
            )}
            {cancelled.map((j) => <Row key={j.id} j={j} cancelled />)}
          </tfoot>
        </table>
      </div>
    </div>
  )
}
