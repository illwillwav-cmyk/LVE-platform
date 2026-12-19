'use client'

import { cn } from 'cn'
import { useQuery } from '@tanstack/react-query'
import Link from 'next/link'
import { useMemo, useState } from 'react'
import { CheckCircle2, Circle, CircleDot, Truck } from 'lucide-react'
import { LoadError } from '@/components/load-error'
import { Input } from '@/components/ui/input'
import { MonoId, ROW_EDGE, StatusChip } from '@/components/ui/status-chip'
import {
  CARD_ROW, CARD_ROWS, CELL_SUB, CHIP_BAR, CHIP_COUNT, CHIP_FILTER, EmptyState, PageHead, StudioCard, StudioPage, TBL, TBL_CELL, TBL_HEAD, TOUCH,
} from '@/components/ui/studio-page'
import { phoenixDay } from '@/lib/az-clock'
import { jobLabel } from '@/lib/job-common'
import { formatCents } from '@/lib/money'
import { fetchPoMoneyByPo, poMoneyByPoKey } from '@/lib/po-cost'
import type { PinTone } from '@/lib/plans'
import { fetchNextVisitDays, nextVisitDaysKey, poLate } from '@/lib/po-late'
import { fetchAllPurchaseOrders, poStatusMeta, poTone, purchasingQueueKey, type PoStatus } from '@/lib/purchasing'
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

const TONE_ICON: Partial<Record<PinTone, typeof Circle>> = { scheduled: Truck, prog: CircleDot, done: CheckCircle2 }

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
  const visits = useQuery({ queryKey: nextVisitDaysKey, queryFn: () => fetchNextVisitDays(createClient()), refetchInterval: 60_000 })
  const today = phoenixDay(new Date())
  const late = (r: { status: string; expected_date: string | null; job: { id: string } | null }) =>
    poLate(r, (r.job && visits.data?.get(r.job.id)) || null, today)
  const lateChip = <StatusChip tone="block">Late</StatusChip>

  const rows = useMemo(() => {
    const all = load.data ?? []
    const f = FILTERS.find((x) => x.id === filter)!
    return all.filter((r) => f.match(r.status as PoStatus)
      && matchesAll([r.vendor_name, r.po_number, r.job && jobLabel(r.job.job_number, r.job.phase_no), r.job?.title, r.job?.customer_name], q))
  }, [load.data, filter, q])

  return (
    <StudioPage>
      <PageHead eyebrow="Vendor POs from job BOMs" title="Purchasing" />

      <div className="flex flex-wrap items-center gap-2">
        <Input type="search" aria-label="Search purchase orders" placeholder="Search…" className="h-9 w-full bg-surface max-lg:h-11 sm:w-64 pointer-coarse:h-11" value={q} onChange={(e) => setQ(e.target.value)} />
        {/* One sideways-scrolling row on a phone, so the list starts on the first screen. */}
        <div role="group" aria-label="Filter purchase orders" className={cn(CHIP_BAR, 'min-w-0 max-sm:w-full max-sm:pb-1')}>
          {FILTERS.map((f) => {
            const count = (load.data ?? []).filter((r) => f.match(r.status as PoStatus)).length
            return (
              <button key={f.id} type="button" aria-pressed={filter === f.id} className={cn(CHIP_FILTER, TOUCH)} onClick={() => setFilter(f.id)}>
                {f.label} <span className={CHIP_COUNT}>({count})</span>
              </button>
            )
          })}
        </div>
      </div>

      {load.isError ? (
        <LoadError what="the purchasing queue" onRetry={() => load.refetch()} />
      ) : (
        <StudioCard title="Purchase orders" count={load.isLoading ? undefined : rows.length}>
          {load.isLoading ? (
            <EmptyState>Loading…</EmptyState>
          ) : rows.length === 0 ? (
            <EmptyState>
              No vendor purchase orders in this view. Open any job → <strong>Materials</strong> tab and click <strong>Generate Vendor POs from BOM</strong> to create them.
            </EmptyState>
          ) : (<>
            {/* A phone gets one row per PO, status up front; the table starts at sm. */}
            <ul aria-label="Purchase orders" className={cn(CARD_ROWS, 'sm:hidden')}>
              {rows.map((r) => {
                const tone = poTone(r.status)
                const Icon = TONE_ICON[tone] ?? Circle
                return (
                  <li key={r.id} className={cn(CARD_ROW, ROW_EDGE[tone], 'flex-col items-start gap-1')}>
                    {r.job ? (
                      <Link href={`/jobs/${r.job.id}?tab=materials`} className="inline-flex min-h-11 items-center gap-1.5 font-semibold break-words text-ink hover:underline">
                        <MonoId>{jobLabel(r.job.job_number, r.job.phase_no)}</MonoId>
                        {r.job.title}
                      </Link>
                    ) : <span className="text-ink-muted">No job</span>}
                    <span className="font-medium break-words text-ink">
                      {r.vendor_name || 'Unassigned Vendor'}{r.po_number && <> · <MonoId>{r.po_number}</MonoId></>}
                    </span>
                    <span className="flex flex-wrap gap-1"><StatusChip tone={tone} icon={<Icon aria-hidden />}>{poStatusMeta(r.status).label}</StatusChip>{late(r) && lateChip}</span>
                    <span className="text-base break-words text-ink-muted">
                      {[r.job?.customer_name, r.fulfillment_method === 'site_delivery' ? 'Push to Site' : 'Shop Pickup', r.staging_location,
                        r.expected_date && `Expected ${r.expected_date}`, `${r.item_count} items`, byPo[r.id] && formatCents(byPo[r.id].orderedCents)].filter(Boolean).join(' · ')}
                    </span>
                  </li>
                )
              })}
            </ul>
            <div className="overflow-x-auto max-sm:hidden">
              <table className={cn(TBL, 'min-w-[760px]')}>
                <thead>
                  <tr>
                    <th className={cn(TBL_HEAD, 'min-w-60')}>Job</th>
                    <th className={TBL_HEAD}>Vendor · PO #</th>
                    <th className={TBL_HEAD}>Status</th>
                    <th className={TBL_HEAD}>Fulfillment</th>
                    <th className={TBL_HEAD}>Expected</th>
                    <th className={cn(TBL_HEAD, 'text-right')}>Items</th>
                    <th className={cn(TBL_HEAD, 'text-right')}>Total</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const tone = poTone(r.status)
                    const Icon = TONE_ICON[tone] ?? Circle
                    return (
                      <tr key={r.id} className="hover:bg-sunken">
                        <td className={TBL_CELL}>
                          {r.job ? (
                            <Link href={`/jobs/${r.job.id}?tab=materials`} className={cn('inline-flex items-center gap-1.5 font-semibold text-ink hover:underline', TOUCH)}>
                              <MonoId>{jobLabel(r.job.job_number, r.job.phase_no)}</MonoId>
                              {r.job.title}
                            </Link>
                          ) : '—'}
                          {r.job?.customer_name && <span className={CELL_SUB}>{r.job.customer_name}</span>}
                        </td>
                        <td className={TBL_CELL}>
                          <span className="font-medium text-ink">{r.vendor_name || 'Unassigned Vendor'}</span>
                          <span className={cn(CELL_SUB, 'whitespace-nowrap')}>{r.po_number ? <MonoId>{r.po_number}</MonoId> : '—'}</span>
                        </td>
                        <td className={TBL_CELL}><span className="flex flex-wrap gap-1"><StatusChip tone={tone} icon={<Icon aria-hidden />}>{poStatusMeta(r.status).label}</StatusChip>{late(r) && lateChip}</span></td>
                        <td className={cn(TBL_CELL, 'text-ink2')}>
                          {r.fulfillment_method === 'site_delivery' ? 'Push to Site' : 'Shop Pickup'}
                          {r.staging_location && <span className={CELL_SUB}>{r.staging_location}</span>}
                        </td>
                        <td className={cn(TBL_CELL, 'whitespace-nowrap text-ink2 tabular-nums')}>{r.expected_date ?? '—'}</td>
                        <td className={cn(TBL_CELL, 'text-right text-ink2 tabular-nums')}>{r.item_count}</td>
                        <td className={cn(TBL_CELL, 'text-right font-medium text-ink tabular-nums')}>{byPo[r.id] ? formatCents(byPo[r.id].orderedCents) : '—'}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </>)}
        </StudioCard>
      )}
    </StudioPage>
  )
}
