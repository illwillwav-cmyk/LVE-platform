'use client'

// Crew-safe: the tech page reuses this, so it imports lib/job-materials, lib/package-feet and nothing that knows a price.
import { useQuery } from '@tanstack/react-query'
import { materialTotals } from '@/lib/job-materials'
import { toOrderText } from '@/lib/package-feet'
import { createClient } from '@/lib/supabase/client'

export interface MaterialRow {
  id: string; item_id: string | null; description: string; manufacturer: string; part_number: string; unit: string
  quantity: number
  task_id: string | null
  task: string // that task's title; rows arrive in task order
}

type Row = { key: string; item_id: string | null; description: string; manufacturer: string; part_number: string; unit: string; quantity: number }

function Table({ rows, text, boxes }: { text: string; rows: Row[]; boxes: Record<string, number> }) {
  // Cable sold by the box or reel, in feet: whole boxes to order. The column shows only when a row has one.
  const toOrder = (m: Row) => (m.item_id && m.unit === 'ft' ? toOrderText(m.quantity, boxes[m.item_id]) : '')
  const any = rows.some(toOrder)
  return (
    // The table scrolls inside its own box on a narrow screen; the page never does.
    <div className="overflow-x-auto">
      <table className={`w-full ${text} [&_td]:px-1.5 [&_th]:px-1.5`}>
        <thead>
          <tr className="border-b text-left whitespace-nowrap text-muted-foreground">
            <th className="py-1">Description</th><th>Manufacturer</th><th>Part no.</th><th className="text-right">Qty</th><th>Unit</th>
            {any && <th>To order</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((m) => (
            <tr key={m.key} className="border-b">
              <td className="py-1 break-words max-sm:min-w-40">{m.description}</td>
              <td className="break-words">{m.manufacturer}</td>
              <td className="break-words">{m.part_number}</td>
              {/* Already rounded to 4 places, so it is printed as it is. */}
              <td className="text-right tabular-nums">{String(m.quantity)}</td>
              <td>{m.unit}</td>
              {any && <td className="whitespace-nowrap">{toOrder(m)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

// `text` is the text size class: the office's compact table by default, 'text-base' on the tech's phone.
export function MaterialsList({ jobId, rows, mode, text = 'text-sm' }: { jobId: string; rows: MaterialRow[]; mode: 'all' | 'task'; text?: string }) {
  // The box size of each item sold by the box (a tech reads no items, so through job_package_feet). Until it loads, or if
  // it fails, the list shows without "To order".
  const { data: boxes = {} } = useQuery({
    queryKey: ['job-package-feet', jobId],
    queryFn: async () => {
      const { data, error } = await createClient().rpc('job_package_feet', { p_job_id: jobId })
      if (error) throw error
      return Object.fromEntries(data.map((r) => [r.item_id, r.package_feet]))
    },
  })
  if (rows.length === 0) return <p className={`${text} text-muted-foreground`}>No material on this job.</p>
  // A total's key is its item id when it has one.
  if (mode === 'all') return <Table rows={materialTotals(rows).map((m) => ({ ...m, item_id: m.key }))} text={text} boxes={boxes} />
  // By task id, not title: two tasks may share a title.
  const groups = new Map<string | null, MaterialRow[]>()
  for (const r of rows) groups.set(r.task_id, [...(groups.get(r.task_id) ?? []), r])
  return (
    <div className="flex flex-col gap-4">
      {[...groups].map(([taskId, group]) => (
        <section key={taskId} aria-label={group[0].task} className="flex flex-col gap-1">
          <h3 className="font-medium break-words">{group[0].task}</h3>
          <Table rows={group.map((r) => ({ ...r, key: r.id }))} text={text} boxes={boxes} />
        </section>
      ))}
    </div>
  )
}
