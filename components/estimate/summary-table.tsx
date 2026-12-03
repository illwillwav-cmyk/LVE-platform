import { summaryRows, type EstimateData } from '@/lib/estimate-data'
import type { LabourClassRow } from '@/lib/library'
import { formatBp, formatCents, formatHours } from '@/lib/money'
import type { EstimateTotals } from '@/lib/pricing'

export function SummaryTable({ data, totals, classes }: { data: EstimateData; totals: EstimateTotals; classes: LabourClassRow[] }) {
  const v = data.version
  const settings: [string, string][] = [
    ['Material markup', formatBp(v.material_markup_bp)], ['Labor markup', formatBp(v.labour_markup_bp)],
    ['Overhead', formatBp(v.overhead_bp)], ['Tax', formatBp(v.tax_bp)], ['Tax applies to labor', v.tax_labour ? 'Yes' : 'No'],
    ['Cable waste', formatBp(v.cable_waste_bp)], ['Material waste', formatBp(v.material_waste_bp)],
    ['Labor difficulty', `× ${v.labour_difficulty}`],
    ...classes.filter((c) => c.id in data.rates).map((c): [string, string] => [`Labor rate: ${c.name}`, `${formatCents(data.rates[c.id])}/h`]),
  ]
  return (
    <div className="flex flex-col gap-6">
      {/* Eight number columns: on a phone the table scrolls inside this box, not the page. */}
      <div className="overflow-x-auto">
        <table className="w-full max-w-4xl min-w-[44rem] text-sm">
          <thead>
            <tr className="border-b text-left">
              {['Section', 'Material cost', 'Labor cost', 'Hours', 'Overhead', 'Sell', 'Gross margin', 'Net margin'].map((h, i) => (
                <th key={h} className={`py-1.5 font-medium ${i ? 'text-right' : ''}`}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {summaryRows(data, totals).map(({ label, m, sellCents }) => (
              <tr key={label} className={`border-b ${m ? '' : 'font-medium'}`}>
                <td className="py-1.5 pr-2">{label}</td>
                <td className="text-right">{m && formatCents(m.materialCostCents)}</td>
                <td className="text-right">{m && formatCents(m.labourCostCents)}</td>
                <td className="text-right">{m && formatHours(m.labourHours)}</td>
                <td className="text-right">{m && formatCents(m.overheadCents)}</td>
                <td className="text-right">{formatCents(sellCents)}</td>
                <td className="text-right">{m && formatBp(m.grossMarginBp)}</td>
                <td className="text-right">{m && formatBp(m.marginBp)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <section aria-label="Estimate settings in force">
        <h2 className="mb-2 text-sm font-medium">Settings in force</h2>
        <dl className="grid max-w-md grid-cols-2 gap-x-6 gap-y-1 text-sm">
          {settings.map(([k, val]) => (
            <div key={k} className="contents">
              <dt className="text-muted-foreground">{k}</dt>
              <dd className="text-right tabular-nums">{val}</dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  )
}
