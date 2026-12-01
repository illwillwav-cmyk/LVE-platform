// Supervisor only: the job's hours and material cost, and the BOM download. The estimate Excel is office only (Q17).
import { SupervisorBudget } from '@/components/field/supervisor-budget'
import type { FieldJobData } from '@/lib/job-common'
import { formatHoursShort } from '@/lib/money'

const download = 'flex h-11 items-center rounded-md border px-4 font-medium hover:bg-muted'

export function BudgetSection({ data }: { data: FieldJobData }) {
  const { job, budget } = data
  // A copy restored from the offline cache before hours used existed has none until it refetches.
  const hoursUsed = data.hoursUsed ?? []
  // A job made from a site has no accepted bid: no hours, material budget or BOM. Its hours used still show.
  if (!job.estimate_id) {
    const used = hoursUsed.reduce((a, h) => a + h.hours, 0)
    return (
      <div className="flex flex-col gap-1">
        <p className="text-muted-foreground">No estimate. This job has no budget.</p>
        <p>Hours used: <span className="tabular-nums">{formatHoursShort(used)}</span></p>
      </div>
    )
  }
  return (
    <div className="flex flex-col gap-3">
      {/* Kept inside its own sideways-scrolling box in case a section name is long on a phone; never the page. */}
      <div className="overflow-x-auto">
        <SupervisorBudget budget={budget} hoursUsed={hoursUsed} />
      </div>
      <div className="flex flex-wrap gap-2">
        <a className={download} href={`/estimates/${job.estimate_id}/bom`}>BOM (Excel)</a>
      </div>
    </div>
  )
}
