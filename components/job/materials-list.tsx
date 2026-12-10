'use client'

// Crew-safe: the tech page reuses this, so it imports lib/job-materials, lib/package-feet, lib/purchasing and nothing that
// knows a price. The office passes `ordering` (Mark ordered); the tech page never does, so its list is unchanged.
import { useMutation, useQuery } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { MonoId } from '@/components/ui/status-chip'
import { markMaterialsOrdered, materialTotals, unmarkMaterialsOrdered } from '@/lib/job-materials'
import { toOrderText } from '@/lib/package-feet'
import { bomLinePo, fetchJobPurchaseOrders, jobPosKey } from '@/lib/purchasing'
import { createClient } from '@/lib/supabase/client'

export interface MaterialRow {
  id: string; item_id: string | null; description: string; manufacturer: string; part_number: string; unit: string
  quantity: number
  task_id: string | null
  task: string // that task's title; rows arrive in task order
  ordered_at?: string | null; ordered_by_name?: string; ordered_note?: string
}

type Row = {
  key: string; item_id: string | null; description: string; manufacturer: string; part_number: string; unit: string; quantity: number
  ids: string[]; sample: MaterialRow; ordered: { at: string; by: string; note: string } | null
  partly: { ordered: number; of: number } | null; openIds: string[]
}

function Table({ rows, text, boxes, lead }: { text: string; rows: Row[]; boxes: Record<string, number>; lead?: (m: Row) => ReactNode }) {
  // Cable sold by the box or reel, in feet: whole boxes to order. The column shows only when a row has one.
  const toOrder = (m: Row) => (m.item_id && m.unit === 'ft' ? toOrderText(m.quantity, boxes[m.item_id]) : '')
  const any = rows.some(toOrder)
  return (
    // The table scrolls inside its own box on a narrow screen; the page never does.
    <div className="overflow-x-auto">
      <table className={`w-full ${text} [&_td]:px-1.5 [&_th]:px-1.5`}>
        <thead>
          <tr className="border-b text-left whitespace-nowrap text-ink-muted">
            {lead && <th className="py-1">Ordered</th>}
            <th className="py-1">Description</th><th>Manufacturer</th><th>Part no.</th><th className="text-right">Qty</th><th>Unit</th>
            {any && <th>To order</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((m) => (
            <tr key={m.key} className="border-b">
              {lead && <td className="py-1 align-middle">{lead(m)}</td>}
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

const shortDay = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
const failed = (e: unknown, fallback: string) => (e instanceof Error && e.message.startsWith('Read only') ? e.message : fallback)

// `text` is the text size class: the office's compact table by default, 'text-base' on the tech's phone.
export function MaterialsList({ jobId, rows, mode, text = 'text-sm', ordering }: {
  jobId: string; rows: MaterialRow[]; mode: 'all' | 'task'; text?: string
  ordering?: { readOnly: boolean; onChanged: () => void }
}) {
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
  // The office only: the same cache the PO panel fills, to show a line that is already on a PO.
  const { data: pos = [], isSuccess: posLoaded } = useQuery({
    queryKey: jobPosKey(jobId),
    queryFn: () => fetchJobPurchaseOrders(createClient(), jobId),
    enabled: !!ordering,
  })
  // Picked lines by row key, for the mode they were picked in.
  const [picked, setPicked] = useState<{ mode: string; lines: Record<string, string[]> }>({ mode, lines: {} })
  const [note, setNote] = useState('')
  const lines = picked.mode === mode ? picked.lines : {}
  const count = Object.keys(lines).length
  const clear = () => { setPicked({ mode, lines: {} }); setNote('') }

  const mark = useMutation({
    mutationFn: (ids: string[]) => markMaterialsOrdered(createClient(), ids, note),
    onSuccess: () => {
      toast.success(`Marked ${count} ordered`)
      clear()
      ordering?.onChanged()
    },
    onError: (e) => toast.error(failed(e, 'Couldn’t mark ordered')),
  })
  const undo = useMutation({
    mutationFn: (ids: string[]) => unmarkMaterialsOrdered(createClient(), ids),
    onSuccess: () => {
      toast.success('Ordered mark removed')
      ordering?.onChanged()
    },
    onError: (e) => toast.error(failed(e, 'Couldn’t undo')),
  })

  if (rows.length === 0) return <p className={`${text} text-ink-muted`}>No material on this job.</p>

  const lead = ordering && ((m: Row) => {
    const po = bomLinePo(m.sample, pos)
    if (po && po.status !== 'waiting_po') return po.po_number ? <MonoId>PO {po.po_number}</MonoId> : <span className="text-ink-muted">{po.vendor_name}</span>
    if (m.ordered) {
      const by = m.ordered.by.split(' ')[0]
      return (
        <div className="flex flex-wrap items-center gap-x-2">
          <span className="whitespace-nowrap">Ordered · {shortDay(m.ordered.at)}{by && ` · ${by}`}</span>
          {!ordering.readOnly && (
            <Button type="button" variant="ghost" size="sm" className="min-h-11!" aria-label={`Undo ordered for ${m.description}`}
              disabled={undo.isPending} onClick={() => undo.mutate(m.ids)}>
              Undo
            </Button>
          )}
          {/* on its own line at every width: a tooltip never shows on touch */}
          {m.ordered.note && <span className="line-clamp-2 basis-full text-ink-muted">{m.ordered.note}</span>}
        </div>
      )
    }
    // On a draft PO: marking it here would leave it on that PO and buy it twice, so it comes off the PO first.
    if (po) return <span className="whitespace-nowrap text-ink-muted">Draft PO · {po.vendor_name || 'Unassigned Vendor'}</span>
    const partly = m.partly && <span className="whitespace-nowrap text-ink-muted">Partly ordered · {String(m.partly.ordered)} of {String(m.partly.of)}</span>
    // No checkbox until the POs load: a line already on a PO must not be marked ordered a second time.
    if (ordering.readOnly || !posLoaded) return partly || null
    return (
      <div className="flex items-center gap-x-2">
        <label className="flex min-h-11! min-w-11 cursor-pointer items-center justify-center">
          <Checkbox
            aria-label={`Select ${m.description}`}
            className="size-5"
            checked={m.key in lines}
            onCheckedChange={(on) => setPicked((p) => {
              const next = { ...(p.mode === mode ? p.lines : {}) }
              if (on) next[m.key] = m.openIds   // a partly ordered part marks only what is still open
              else delete next[m.key]
              return { mode, lines: next }
            })}
          />
        </label>
        {partly}
      </div>
    )
  })

  const bar = ordering && !ordering.readOnly && count > 0 && (
    // Under the list and stuck to the bottom of the screen, so the button is in reach while picking lines far down a long BOM.
    <div role="group" aria-label="Mark ordered"
      className="sticky bottom-[var(--office-bar,env(safe-area-inset-bottom))] z-10 flex flex-wrap items-center gap-2 rounded-md border bg-card p-2 shadow-card">
      <span className="text-sm font-medium">{count} selected</span>
      <Input
        aria-label="Order note (optional)"
        placeholder="e.g. Graybar counter, will-call"
        className="min-h-11! min-w-48 flex-1 text-base sm:text-sm"
        value={note}
        onChange={(e) => setNote(e.target.value)}
      />
      <Button type="button" className="min-h-11!" disabled={mark.isPending} onClick={() => mark.mutate(Object.values(lines).flat())}>
        Mark ordered
      </Button>
      <Button type="button" variant="ghost" className="min-h-11!" onClick={clear}>Clear</Button>
    </div>
  )

  const single = (r: MaterialRow): Row => ({
    ...r, key: r.id, ids: [r.id], sample: r, partly: null, openIds: r.ordered_at ? [] : [r.id],
    ordered: r.ordered_at ? { at: r.ordered_at, by: r.ordered_by_name ?? '', note: r.ordered_note ?? '' } : null,
  })
  // A total's key is its item id when it has one.
  if (mode === 'all') {
    const totals = materialTotals(rows).map((m) => ({ ...m, item_id: m.key }))
    const table = <Table rows={totals} text={text} boxes={boxes} lead={lead || undefined} />
    return ordering ? <div className="flex flex-col gap-2">{table}{bar}</div> : table
  }
  // By task id, not title: two tasks may share a title.
  const groups = new Map<string | null, MaterialRow[]>()
  for (const r of rows) groups.set(r.task_id, [...(groups.get(r.task_id) ?? []), r])
  return (
    <div className="flex flex-col gap-4">
      {[...groups].map(([taskId, group]) => (
        <section key={taskId} aria-label={group[0].task} className="flex flex-col gap-1">
          <h3 className="font-medium break-words">{group[0].task}</h3>
          <Table rows={group.map(single)} text={text} boxes={boxes} lead={lead || undefined} />
        </section>
      ))}
      {bar}
    </div>
  )
}
