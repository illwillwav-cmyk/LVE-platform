'use client'

import { confirmText, restoreRecord, trashRecord } from '@/lib/trash'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronDown, ChevronRight, Download, Mail, MoreHorizontal, Send, Trash2 } from 'lucide-react'
import { useRef, useState } from 'react'
import { toast } from 'sonner'
import { LoadError } from '@/components/load-error'
import { PoSentDialog, Radios } from '@/components/job/po-sent-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import {
  fetchJobPurchaseOrders, generateJobPosFromBom, generatePosForNewMaterial, jobPosKey,
  poLogistics, poStatusMeta, poStepChoices, purchasingQueueKey, updatePoItemReceived, updatePurchaseOrder,
  type FulfillmentMethod, type PoStatus, type PoWithItems,
} from '@/lib/purchasing'
import { formatCents, formatUnitCost, parseUnitCostToCents } from '@/lib/money'
import { fetchJobPoMoney, jobPoMoneyKey, poLineMoney, poMailto, poMoneyByPoKey, savePoLineCost, ZERO_MONEY, type PoMoney } from '@/lib/po-cost'
import { fetchInventoryLocations, inventoryLocationsKey, inventoryStockKey, inventoryTxKey, type InventoryLocationRow } from '@/lib/inventory'
import { suppliersQuery } from '@/lib/suppliers'
import { createClient } from '@/lib/supabase/client'

function fmtWhen(iso: string | null) {
  return iso ? new Date(iso).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : ''
}

export function PoCard({
  po,
  jobId,
  jobCode,
  siteAddress,
  companyName,
  vendorEmail,
  readOnly,
  names,
  locations,
  poMoney,
  costs,
}: {
  po: PoWithItems
  jobId: string
  jobCode: string
  siteAddress: string
  companyName: string
  vendorEmail: string
  readOnly: boolean
  names: Map<string, string>
  locations: InventoryLocationRow[]
  poMoney: PoMoney
  costs: Record<string, number>
}) {
  const queryClient = useQueryClient()
  const [expanded, setExpanded] = useState(true)
  const [sending, setSending] = useState(false)
  const [costErrors, setCostErrors] = useState<Record<string, string>>({})
  const downloadRef = useRef<HTMLAnchorElement>(null)
  const meta = poStatusMeta(po.status)
  const hasPoNumber = po.po_number.trim().length > 0
  const pdfHref = `/purchasing/${po.id}/pdf`
  const shipTo = po.fulfillment_method === 'site_delivery' ? (siteAddress || 'Site delivery') : 'Will call'
  const mailto = hasPoNumber
    ? poMailto({
        vendorEmail,
        poNumber: po.po_number.trim(),
        companyName: companyName || 'Your Company',
        jobLabel: jobCode,
        shipTo,
        expectedDate: po.expected_date,
      })
    : ''

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: jobPosKey(jobId) })
    queryClient.invalidateQueries({ queryKey: jobPoMoneyKey(jobId) })
    queryClient.invalidateQueries({ queryKey: purchasingQueueKey })
    queryClient.invalidateQueries({ queryKey: poMoneyByPoKey })
  }

  const patchCost = useMutation({
    mutationFn: ({ itemId, cents }: { itemId: string; cents: number }) => savePoLineCost(createClient(), itemId, cents),
    onSuccess: invalidate,
    onError: () => toast.error('Couldn’t save unit cost'),
  })

  const patchPo = useMutation({
    mutationFn: (patch: Parameters<typeof updatePurchaseOrder>[2]) => updatePurchaseOrder(createClient(), po.id, patch),
    onSuccess: invalidate,
    onError: () => toast.error('Couldn’t save purchase order update'),
  })

  const patchItem = useMutation({
    // A new PO already receives into the main warehouse (set by the database).
    mutationFn: ({ itemId, qty }: { itemId: string; qty: number; lowered: boolean }) => updatePoItemReceived(createClient(), itemId, qty),
    onSuccess: (_, { lowered }) => {
      invalidate()
      queryClient.invalidateQueries({ queryKey: inventoryStockKey })
      queryClient.invalidateQueries({ queryKey: inventoryTxKey })
      if (lowered) toast.info('Stock is not taken back automatically; adjust it in Inventory.')
    },
    onError: () => toast.error('Couldn’t update received quantity'),
  })

  const removePo = useMutation({
    // to the Trash, so Settings → Trash (or Undo) brings it back
    mutationFn: () => trashRecord(createClient(), 'purchase_order', po.id),
    onSuccess: () => {
      invalidate()
      toast(`Moved the ${po.vendor_name || ''} PO to Trash`.replace('  ', ' '), { duration: 8000, action: { label: 'Undo',
        onClick: () => void restoreRecord(createClient(), 'purchase_order', po.id).then(invalidate, (e: Error) => toast.error(e.message)) } })
    },
    onError: (e: Error) => toast.error(e.message),
  })

  const receivedCount = po.items.filter((i) => Number(i.quantity_received) >= Number(i.quantity_ordered) && Number(i.quantity_ordered) > 0).length

  const logistics = poLogistics(po)
  const choices = poStepChoices(po.fulfillment_method as FulfillmentMethod)
  // The exact status only (a legacy Ordered shows under Sent): a pickup PO at Delivered to site must not read as Arrived at shop.
  // The chip still names it.
  const current = choices.find((c) => c.status === po.status)?.status ?? (po.status === 'ordered' ? 'po_issued' : null)
  const setStatus = (status: PoStatus) =>
    patchPo.mutate({
      status,
      ...(status === 'ready_pickup' ? { fulfillment_method: 'pickup' as const } : {}),
      ...(status === 'pushed_site' ? { fulfillment_method: 'site_delivery' as const } : {}),
    })

  return (
    <div className="flex flex-col gap-3 rounded-md border bg-card p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          className="inline-flex min-h-11! items-center gap-1 font-semibold"
          onClick={() => setExpanded((e) => !e)}
        >
          {expanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
          {po.vendor_name || 'Unassigned Vendor'}
        </button>
        <Badge variant="outline" className={meta.tone}>{meta.label}</Badge>
        {po.po_number && <span className="font-mono text-xs text-ink-muted">PO #{po.po_number}</span>}
        <span className="text-xs text-ink-muted">
          {po.items.length} {po.items.length === 1 ? 'item' : 'items'}
          {po.items.length > 0 ? ` · ${receivedCount}/${po.items.length} received` : ''}
        </span>
        <div className="ml-auto flex flex-wrap items-center gap-1.5">
          <a ref={downloadRef} href={pdfHref} download className="hidden" aria-hidden tabIndex={-1} />
          {!readOnly && (
            <Button type="button" className="min-h-11!" variant={po.sent_on ? 'outline' : 'default'} onClick={() => setSending(true)}>
              <Send className="mr-1 h-3.5 w-3.5" />
              {po.sent_on ? 'Edit sent details' : 'PO sent'}
            </Button>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button type="button" variant="outline" className="min-h-11!" aria-label={`More actions for ${po.vendor_name || 'Unassigned Vendor'}`} />}>
              <MoreHorizontal className="mr-1 h-4 w-4" />
              More
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-auto min-w-48">
              {hasPoNumber ? (
                <>
                  <DropdownMenuItem className="min-h-11!" render={<a href={pdfHref} download />}>
                    <Download className="h-4 w-4" />
                    Download PDF
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    className="min-h-11!"
                    data-mailto={mailto}
                    onClick={() => {
                      downloadRef.current?.click()
                      window.location.href = mailto
                      toast.success(
                        vendorEmail
                          ? 'PDF downloaded. Attach it to the email.'
                          : `PDF downloaded. Attach it to the email. Add ${po.vendor_name || 'this vendor'}'s email in Settings › Vendors`,
                      )
                    }}
                  >
                    <Mail className="h-4 w-4" />
                    Email vendor
                  </DropdownMenuItem>
                </>
              ) : (
                <>
                  <DropdownMenuItem className="min-h-11!" disabled title="Download PDF: add a PO number first">
                    <Download className="h-4 w-4" />
                    Add a PO number first
                  </DropdownMenuItem>
                  <DropdownMenuItem className="min-h-11!" disabled title="Email vendor: add a PO number first">
                    <Mail className="h-4 w-4" />
                    Add a PO number first
                  </DropdownMenuItem>
                </>
              )}
              {!readOnly && (
                <DropdownMenuItem
                  className="min-h-11!"
                  variant="destructive"
                  disabled={removePo.isPending}
                  onClick={() => confirm(confirmText('purchase_order', `${po.vendor_name || 'this'} PO`, false)) && removePo.mutate()}
                >
                  <Trash2 className="h-4 w-4" />
                  Remove
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
      {logistics && <p className="text-sm text-foreground">{logistics}</p>}
      {sending && <PoSentDialog po={po} open={sending} onOpenChange={setSending} onSaved={invalidate} />}

      {/* Sent goes through PO sent, which asks for the QuickBooks PO # and how it's coming */}
      <Radios label="Status" value={current} onChange={(s) => (s === 'po_issued' && !po.sent_on ? setSending(true) : setStatus(s))} disabled={readOnly || patchPo.isPending}
        options={choices.map((c) => ({ id: c.status, label: c.label }))} />

      {/* PO Controls Grid */}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
        <label className="flex flex-col gap-1 text-xs text-ink-muted">
          Receive into
          <select
            className="min-h-11! rounded-md border bg-background px-2 text-base text-foreground sm:text-sm"
            disabled={readOnly}
            value={po.receive_location_id ?? ''}
            onChange={(e) => patchPo.mutate({ receive_location_id: e.target.value || null })}
          >
            <option value="">Not into stock</option>
            {locations.map((l) => (
              <option key={l.id} value={l.id}>{l.name}</option>
            ))}
          </select>
        </label>

        {/* Once sent, PO #, Expected and Tracking live in Edit sent details only, so the two never disagree. */}
        {!po.sent_on && (
          <label className="flex flex-col gap-1 text-xs text-ink-muted">
            PO #
            <Input
              key={po.po_number}
              className="min-h-11! text-base font-mono sm:text-sm"
              defaultValue={po.po_number}
              readOnly={readOnly}
              placeholder="e.g. PO-2041"
              onBlur={(e) => {
                const v = e.target.value.trim()
                if (v !== po.po_number) {
                  const nextStatus = po.status === 'waiting_po' && v ? 'po_issued' : po.status
                  patchPo.mutate({ po_number: v, status: nextStatus })
                }
              }}
            />
          </label>
        )}

        <label className="flex flex-col gap-1 text-xs text-ink-muted">
          Crew gets it from
          <select
            className="min-h-11! rounded-md border bg-background px-2 text-base text-foreground sm:text-sm"
            disabled={readOnly}
            value={po.fulfillment_method}
            onChange={(e) => patchPo.mutate({ fulfillment_method: e.target.value as FulfillmentMethod })}
          >
            <option value="pickup">Shop (tech picks up)</option>
            <option value="site_delivery">Site drop</option>
          </select>
        </label>

        <label className="flex flex-col gap-1 text-xs text-ink-muted">
          Staging / Drop Location
          <Input
            key={po.staging_location}
            className="min-h-11! text-base sm:text-sm"
            defaultValue={po.staging_location}
            readOnly={readOnly}
            placeholder="Bay 2 / Site Gang Box"
            onBlur={(e) => e.target.value.trim() !== po.staging_location && patchPo.mutate({ staging_location: e.target.value.trim() })}
          />
        </label>

        {!po.sent_on && (
          <>
            <label className="flex flex-col gap-1 text-xs text-ink-muted">
              Expected Date
              <Input
                key={po.expected_date ?? ''}
                type="date"
                className="min-h-11! text-base sm:text-sm"
                defaultValue={po.expected_date ?? ''}
                readOnly={readOnly}
                onBlur={(e) => (e.target.value || null) !== po.expected_date && patchPo.mutate({ expected_date: e.target.value || null })}
              />
            </label>

            <label className="flex flex-col gap-1 text-xs text-ink-muted">
              Tracking #
              <Input
                key={po.tracking_number}
                className="min-h-11! text-base font-mono sm:text-sm"
                defaultValue={po.tracking_number}
                readOnly={readOnly}
                placeholder="Optional"
                onBlur={(e) => e.target.value.trim() !== po.tracking_number && patchPo.mutate({ tracking_number: e.target.value.trim() })}
              />
            </label>
          </>
        )}
      </div>

      <label className="flex flex-col gap-1 text-xs text-ink-muted">
        Coordinator / Staging Notes
        <Input
          key={po.notes}
          className="min-h-11! text-base sm:text-sm"
          defaultValue={po.notes}
          readOnly={readOnly}
          placeholder="Backorder notes, pickup instructions, site contact for delivery..."
          onBlur={(e) => e.target.value.trim() !== po.notes && patchPo.mutate({ notes: e.target.value.trim() })}
        />
      </label>

      {(po.picked_up_at || po.verified_on_site_at) && (
        <div className="flex flex-wrap gap-4 text-xs text-ink-muted">
          {po.picked_up_at && (
            <span>
              Picked up by <strong>{names.get(po.picked_up_by ?? '') ?? 'Tech'}</strong> on {fmtWhen(po.picked_up_at)}
            </span>
          )}
          {po.verified_on_site_at && (
            <span>
              Verified on site by <strong>{names.get(po.verified_on_site_by ?? '') ?? 'Tech'}</strong> on {fmtWhen(po.verified_on_site_at)}
            </span>
          )}
        </div>
      )}

      {expanded && po.items.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-xs [&_td]:px-1.5 [&_th]:px-1.5">
            <thead>
              <tr className="border-b text-left text-ink-muted">
                <th className="py-1">Manufacturer</th>
                <th>Part #</th>
                <th>Description</th>
                <th className="text-right">Ordered</th>
                <th className="w-24 text-right">Received</th>
                <th>Unit</th>
                <th className="w-28 text-right">Unit cost</th>
                <th className="text-right">Ext</th>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {po.items.map((item) => {
                const cost = item.id in costs ? costs[item.id] : 0
                const lineMoney = poLineMoney(po.status as PoStatus, item, cost)
                const costError = costErrors[item.id]
                return (
                  <tr key={item.id} className="border-b last:border-b-0">
                    <td className="py-1">{item.manufacturer}</td>
                    <td className="font-mono">{item.part_number}</td>
                    <td className="break-words">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span>{item.description}</span>
                        {cost === 0 && <Badge variant="outline" className="text-[10px] text-amber-800 border-amber-300 bg-amber-50">No cost</Badge>}
                      </div>
                      {!item.item_id && <span className="block text-ink-muted">Not a catalogue item: not added to stock.</span>}
                    </td>
                    <td className="text-right">{Number(item.quantity_ordered)}</td>
                    <td className="text-right">
                      <Input
                        key={String(item.quantity_received)}
                        type="number"
                        step="any"
                        min="0"
                        readOnly={readOnly}
                        className="ml-auto min-h-11! w-20 text-right text-xs tabular-nums"
                        defaultValue={String(Number(item.quantity_received))}
                        onBlur={(e) => {
                          const v = Number(e.target.value)
                          if (Number.isFinite(v) && v >= 0 && v !== Number(item.quantity_received)) {
                            patchItem.mutate({ itemId: item.id, qty: v, lowered: v < Number(item.quantity_received) && !!item.item_id })
                          }
                        }}
                      />
                    </td>
                    <td>{item.unit}</td>
                    <td className="text-right">
                      <Input
                        key={`${item.id}-${cost}`}
                        aria-label={`Unit cost for ${item.description}`}
                        inputMode="decimal"
                        readOnly={readOnly}
                        className="ml-auto min-h-11! w-24 text-right text-xs tabular-nums"
                        defaultValue={formatUnitCost(cost)}
                        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
                        onBlur={(e) => {
                          if (readOnly) return
                          const parsed = parseUnitCostToCents(e.target.value)
                          if (parsed === null || parsed < 0) {
                            setCostErrors((prev) => ({ ...prev, [item.id]: 'Enter a cost like $12.50' }))
                            return
                          }
                          setCostErrors((prev) => {
                            if (!(item.id in prev)) return prev
                            const next = { ...prev }
                            delete next[item.id]
                            return next
                          })
                          if (parsed !== cost) patchCost.mutate({ itemId: item.id, cents: parsed })
                        }}
                      />
                      {costError && <span role="alert" className="block text-[11px] text-destructive">{costError}</span>}
                    </td>
                    <td className="text-right font-medium">{formatCents(lineMoney.orderedCents)}</td>
                  </tr>
                )
              })}
            </tbody>
            <tfoot>
              <tr className="border-t font-semibold">
                <td colSpan={7} className="py-1.5 text-right text-ink-muted">Total</td>
                <td className="py-1.5 text-right tabular-nums">{formatCents(poMoney.orderedCents)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </div>
  )
}

export function PurchasingPanel({
  jobId,
  jobCode = '',
  siteAddress = '',
  readOnly,
  profiles,
}: {
  jobId: string
  jobCode?: string
  siteAddress?: string
  readOnly: boolean
  profiles?: { id: string; full_name: string | null }[]
}) {
  const queryClient = useQueryClient()
  const load = useQuery({
    queryKey: jobPosKey(jobId),
    queryFn: () => fetchJobPurchaseOrders(createClient(), jobId),
    refetchInterval: 15_000,
  })
  const money = useQuery({
    queryKey: jobPoMoneyKey(jobId),
    queryFn: () => fetchJobPoMoney(createClient(), jobId),
    refetchInterval: 15_000,
  })
  const suppliers = useQuery(suppliersQuery)
  const company = useQuery({
    queryKey: ['company-settings', 'name'],
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await createClient().from('company_settings').select('company_name').single()
      if (error) throw error
      return data.company_name
    },
  })

  const generate = useMutation({
    mutationFn: () => generateJobPosFromBom(createClient(), jobId),
    onSuccess: (count) => {
      queryClient.invalidateQueries({ queryKey: jobPosKey(jobId) })
      queryClient.invalidateQueries({ queryKey: jobPoMoneyKey(jobId) })
      queryClient.invalidateQueries({ queryKey: purchasingQueueKey })
      queryClient.invalidateQueries({ queryKey: poMoneyByPoKey })
      if (count > 0) toast.success(`Created ${count} vendor PO${count === 1 ? '' : 's'} from BOM`)
      else toast.info('Nothing new to order')
    },
    onError: () => toast.error('Couldn’t generate vendor POs from BOM'),
  })

  const generateNew = useMutation({
    mutationFn: () => generatePosForNewMaterial(createClient(), jobId),
    onSuccess: (count) => {
      queryClient.invalidateQueries({ queryKey: jobPosKey(jobId) })
      queryClient.invalidateQueries({ queryKey: jobPoMoneyKey(jobId) })
      queryClient.invalidateQueries({ queryKey: purchasingQueueKey })
      queryClient.invalidateQueries({ queryKey: poMoneyByPoKey })
      if (count > 0) toast.success(`${count} ${count === 1 ? 'line' : 'lines'} added`)
      else toast.info('Nothing new to order')
    },
    onError: () => toast.error('Couldn’t generate POs for new material'),
  })

  const locations = useQuery({ queryKey: inventoryLocationsKey, queryFn: () => fetchInventoryLocations(createClient()) })
  const names = new Map((profiles ?? []).map((p) => [p.id, p.full_name || 'Team member']))
  const emailBySupplier = new Map((suppliers.data ?? []).map((s) => [s.id, s.email]))

  if (load.isError) return <LoadError what="purchase orders" onRetry={() => load.refetch()} />
  const pos = load.data ?? []
  const jobMoney = money.data?.job ?? ZERO_MONEY
  const byPo = money.data?.byPo ?? {}
  const costs = money.data?.costs ?? {}

  return (
    <section className="flex flex-col gap-3 rounded-md border p-3" aria-label="Vendor POs & Material Fulfillment">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold">Vendor POs &amp; Material Staging</h2>
          {pos.length > 0 && !money.data ? (
            // Costs still loading, or failed: never show them as $0.00
            <p className="text-xs text-ink-muted">{money.isError ? 'Costs could not be loaded.' : 'Loading costs…'}</p>
          ) : pos.length > 0 ? (
            <p className="text-xs text-ink-muted tabular-nums">
              Ordered {formatCents(jobMoney.orderedCents)} · Committed {formatCents(jobMoney.committedCents)} · Received {formatCents(jobMoney.receivedCents)}
              {jobMoney.noCostLines > 0 && ` · ${jobMoney.noCostLines} ${jobMoney.noCostLines === 1 ? 'line has' : 'lines have'} no cost`}
            </p>
          ) : (
            <p className="text-xs text-ink-muted">
              Track coordinator POs by vendor, stage orders for shop pickup, or push materials directly to site inventory.
            </p>
          )}
        </div>
        {!readOnly && pos.length === 0 && (
          <Button size="sm" disabled={generate.isPending} onClick={() => generate.mutate()}>
            {generate.isPending ? 'Generating…' : 'Generate Vendor POs from BOM'}
          </Button>
        )}
        {!readOnly && pos.length > 0 && (
          <Button size="sm" variant="outline" disabled={generateNew.isPending} onClick={() => generateNew.mutate()}>
            {generateNew.isPending ? 'Checking…' : 'Generate POs for new material'}
          </Button>
        )}
      </div>

      {load.isLoading ? (
        <p className="text-sm text-ink-muted">Loading purchase orders…</p>
      ) : pos.length === 0 ? (
        <p className="text-sm text-ink-muted">
          No vendor POs created yet. Click <strong>Generate Vendor POs from BOM</strong> to split this job’s materials by vendor for purchasing.
        </p>
      ) : (
        <div className="flex flex-col gap-3">
          {pos.map((po) => (
            <PoCard
              key={po.id}
              po={po}
              jobId={jobId}
              jobCode={jobCode}
              siteAddress={siteAddress}
              companyName={company.data ?? ''}
              vendorEmail={po.supplier_id ? (emailBySupplier.get(po.supplier_id) ?? '') : ''}
              readOnly={readOnly}
              names={names}
              locations={locations.data ?? []}
              poMoney={byPo[po.id] ?? ZERO_MONEY}
              costs={costs}
            />
          ))}
        </div>
      )}
    </section>
  )
}
