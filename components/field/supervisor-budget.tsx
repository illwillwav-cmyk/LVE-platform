// Supervisor only: hours, hours used and material cost per accepted section, from job_budget and job_hours_used.
// No labour dollars, sell or margin (Q17), and hours used are hours only.
import type { BudgetRow, FieldJobData } from '@/lib/job-common'
import { formatCents, formatHoursShort } from '@/lib/money'

// "Over" is written beside the number, never shown by colour alone. A section bid at 0 hours with any used is Over.
function Used({ used, bid }: { used: number; bid: number }) {
  return <>{formatHoursShort(used)}{used > bid && <span className="ml-1.5 font-medium text-red-700 dark:text-red-400">Over</span>}</>
}

export function SupervisorBudget({ budget, hoursUsed }: { budget: BudgetRow[]; hoursUsed: FieldJobData['hoursUsed'] }) {
  const hours = budget.reduce((a, b) => a + b.labour_hours, 0)
  const material = budget.reduce((a, b) => a + b.material_cost_cents, 0)
  const known = new Set(budget.map((b) => b.section_id))
  const usedOn = (id: string) => hoursUsed.reduce((a, h) => a + (h.section_id === id ? h.hours : 0), 0)
  const used = hoursUsed.reduce((a, h) => a + h.hours, 0)
  // Time on a task with no section, no task, or a section not in the bid.
  const other = hoursUsed.reduce((a, h) => a + (h.section_id !== null && known.has(h.section_id) ? 0 : h.hours), 0)
  return (
    <div className="flex flex-col gap-2">
      <h3 className="font-medium">Accepted bid: frozen when the job was created</h3>
      <div className="overflow-x-auto">{/* the table scrolls inside its own box on a phone; the page never does */}
        <table className="w-full text-sm tabular-nums [&_td]:px-1.5 [&_th]:px-1.5">
          <thead>
            <tr className="border-b text-left whitespace-nowrap text-muted-foreground">
              <th className="py-1">Section</th><th className="text-right">Hours</th><th className="text-right">Hours used</th>
              <th className="text-right">Material cost</th>
            </tr>
          </thead>
          <tbody>
            {budget.map((b) => (
              <tr key={b.section_id} className="border-b">
                <td className="py-1 break-words max-sm:min-w-40">
                  {b.section_name}
                  {b.is_alternate && <span className="ml-2 rounded-md border px-1.5 text-xs text-muted-foreground">Alternate</span>}
                </td>
                <td className="text-right">{formatHoursShort(b.labour_hours)}</td>
                <td className="text-right whitespace-nowrap"><Used used={usedOn(b.section_id)} bid={b.labour_hours} /></td>
                <td className="text-right">{formatCents(b.material_cost_cents)}</td>
              </tr>
            ))}
            {other > 0 && (
              <tr className="border-b">
                <td className="py-1">Not on a bid section</td><td className="text-right">–</td>
                <td className="text-right">{formatHoursShort(other)}</td><td className="text-right">–</td>
              </tr>
            )}
          </tbody>
          <tfoot>
            <tr className="font-medium">
              <td className="py-1">Total (material only)</td>
              <td className="text-right">{formatHoursShort(hours)}</td>
              <td className="text-right whitespace-nowrap"><Used used={used} bid={hours} /></td>
              <td className="text-right">{formatCents(material)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  )
}
