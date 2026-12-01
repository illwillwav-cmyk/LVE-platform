'use client'

import { useQuery } from '@tanstack/react-query'
import Link from 'next/link'
import { useMemo, useState } from 'react'
import { LoadError } from '@/components/load-error'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { jobLabel } from '@/lib/job-common'
import { formatCents } from '@/lib/money'
import { fetchPoMoneyByPo, poMoneyByPoKey } from '@/lib/po-cost'
import { fetchAllPurchaseOrders, poStatusMeta, purchasingQueueKey, type PoStatus } from '@/lib/purchasing'
import { matchesAll } from '@/lib/search'
import { createClient } from '@/lib/supabase/client'

type Filter = 'open' | 'waiting_po' | 'in_transit' | 'ready' | 'done' | 'all'

const FILTERS: { id: Filter; label: string; match: (s: PoStatus) => boolean }[] = [
  { id: 'open', label: 'Open', match: (s) => s !== 'picked_up' && s !== 'on_site' },
  { id: 'waiting_po', label: 'Waiting for PO', match: (s) => s === 'waiting_po' },
  { id: 'in_transit', label: 'PO Issued / Ordered', match: (s) => s === 'po_issued' || s === 'ordered' },
  { id: 'ready', label: 'At Shop / Ready / Pushed', match: (s) => s === 'received_shop' || s === 'ready_pickup' || s === 'pushed_site' },
  { id: 'done', label: 'Picked Up / On Site', match: (s) => s === 'picked_up' || s === 'on_site' },
  { id: 'all', label: 'All', match: () => true },
]

export default function PurchasingPage() {
  const [filter, setFilter] = useState<Filter>('open')
  const [q, setQ] = useState('')
  const load = useQuery({
    queryKey: purchasingQueueKey,
    queryFn: () => fetchAllPurchaseOrders(createClient()),
    refetchInterval: 15_000,
  })
  const money = useQuery({
    queryKey: poMoneyByPoKey,
    queryFn: () => fetchPoMoneyByPo(createClient()),
    refetchInterval: 15_000,
  })
  const byPo = money.data ?? {}

  const rows = useMemo(() => {
    const all = load.data ?? []
    const f = FILTERS.find((x) => x.id === filter)!
    return all.filter((r) => f.match(r.status as PoStatus)
      && matchesAll([r.vendor_name, r.po_number, r.job && jobLabel(r.job.job_number, r.job.phase_no), r.job?.title, r.job?.customer_name], q))
  }, [load.data, filter, q])

  return (
    <div className="flex flex-col gap-4">
      <header className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h1 className="text-xl font-semibold">Purchasing &amp; Material Staging</h1>
          <p className="text-sm text-muted-foreground">
            Vendor POs generated from job BOMs — issue POs, track deliveries, stage shop pickups, or push materials to site inventory.
          </p>
        </div>
      </header>

      <Input type="search" aria-label="Search purchase orders" placeholder="Search…" className="h-9 w-full sm:w-64" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="flex flex-wrap gap-1.5">
        {FILTERS.map((f) => {
          const count = (load.data ?? []).filter((r) => f.match(r.status as PoStatus)).length
          return (
            <Button
              key={f.id}
              size="sm"
              variant={filter === f.id ? 'default' : 'outline'}
              onClick={() => setFilter(f.id)}
            >
              {f.label} ({count})
            </Button>
          )
        })}
      </div>

      {load.isError ? (
        <LoadError what="the purchasing queue" onRetry={() => load.refetch()} />
      ) : load.isLoading ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : rows.length === 0 ? (
        <p className="rounded-md border p-6 text-sm text-muted-foreground">
          No vendor purchase orders in this view. Open any job → <strong>Materials</strong> tab and click <strong>Generate Vendor POs from BOM</strong> to create them.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-md border">
          <table className="w-full text-sm [&_td]:px-3 [&_th]:px-3">
            <thead>
              <tr className="border-b bg-muted/40 text-left text-xs text-muted-foreground">
                <th className="py-2">Job</th>
                <th>Vendor</th>
                <th>PO #</th>
                <th>Status</th>
                <th>Fulfillment / Staging</th>
                <th>Expected</th>
                <th className="text-right">Items</th>
                <th className="text-right">Total</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const meta = poStatusMeta(r.status)
                return (
                  <tr key={r.id} className="border-b last:border-b-0 hover:bg-muted/20">
                    <td className="py-2">
                      {r.job ? (
                        <Link href={`/jobs/${r.job.id}?tab=materials`} className="font-medium underline">
                          <span className="mr-1.5 font-mono text-xs text-muted-foreground">{jobLabel(r.job.job_number, r.job.phase_no)}</span>
                          {r.job.title}
                        </Link>
                      ) : '—'}
                      {r.job?.customer_name && <div className="text-xs text-muted-foreground">{r.job.customer_name}</div>}
                    </td>
                    <td className="font-medium">{r.vendor_name || 'Unassigned Vendor'}</td>
                    <td className="font-mono text-xs">{r.po_number || '—'}</td>
                    <td><Badge variant="outline" className={meta.tone}>{meta.label}</Badge></td>
                    <td className="text-xs">
                      <div>{r.fulfillment_method === 'site_delivery' ? 'Push to Site' : 'Shop Pickup'}</div>
                      {r.staging_location && <div className="text-muted-foreground">{r.staging_location}</div>}
                    </td>
                    <td className="text-xs tabular-nums">{r.expected_date ?? '—'}</td>
                    <td className="text-right tabular-nums">{r.item_count}</td>
                    <td className="text-right font-medium tabular-nums">{byPo[r.id] ? formatCents(byPo[r.id].orderedCents) : '—'}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
