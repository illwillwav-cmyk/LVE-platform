'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { invalidateCatalogue, itemsQuery } from '@/lib/library'
import { formatUnitCost } from '@/lib/money'
import { PartlySavedError } from '@/lib/paging'
import { applyPriceImport, guessColumns, pickImport, planPriceImport, readPriceFile, type PriceColumns, type PricePlan } from '@/lib/price-import'
import { createClient } from '@/lib/supabase/client'
import type { SupplierRow } from '@/lib/suppliers'
import { allVendorPricesKey, fetchAllVendorPricesForSupplier } from '@/lib/vendor-prices'

const selectClass = 'h-8 w-full rounded-md border border-input bg-background px-2 text-sm'

export function PriceImportDialog({
  supplier,
  open,
  onClose,
}: {
  supplier: SupplierRow | null
  open: boolean
  onClose: () => void
}) {
  return (
    <Dialog open={open && !!supplier} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        {open && supplier && <PriceImportBody key={supplier.id} supplier={supplier} onClose={onClose} />}
      </DialogContent>
    </Dialog>
  )
}

function PriceImportBody({ supplier, onClose }: { supplier: SupplierRow; onClose: () => void }) {
  const queryClient = useQueryClient()
  const [fileError, setFileError] = useState<string | null>(null)
  const [partialError, setPartialError] = useState<string | null>(null)
  const [headers, setHeaders] = useState<string[]>([])
  const [rows, setRows] = useState<Record<string, string>[]>([])
  const [cols, setCols] = useState<Partial<PriceColumns>>({})
  // Rows the office flipped from their default tick (big moves start unticked, the rest ticked), for the plan they saw.
  // A new plan (file, column mapping) starts clean, so a row can't turn into a big move and stay ticked.
  const [flips, setFlips] = useState<{ plan: PricePlan | null; ids: Set<string> }>({ plan: null, ids: new Set() })

  const itemsLoad = useQuery(itemsQuery)
  const pricesLoad = useQuery({
    queryKey: [...allVendorPricesKey, 'supplier', supplier.id],
    queryFn: () => fetchAllVendorPricesForSupplier(createClient(), supplier.id),
  })

  const plan = useMemo(() => {
    if (!rows.length || !cols.part || !cols.cost || !itemsLoad.data || !pricesLoad.data) return null
    return planPriceImport(
      rows,
      {
        part: cols.part,
        cost: cols.cost,
        ...(cols.vendorPart ? { vendorPart: cols.vendorPart } : {}),
        ...(cols.manufacturer ? { manufacturer: cols.manufacturer } : {}),
        ...(cols.msrp ? { msrp: cols.msrp } : {}),
      },
      supplier.id,
      itemsLoad.data,
      pricesLoad.data,
    )
  }, [rows, cols, supplier.id, itemsLoad.data, pricesLoad.data])

  const flipped = flips.plan === plan ? flips.ids : new Set<string>()
  const picked = plan ? pickImport(plan, flipped) : { changes: [], msrp: [] }
  const chosen = picked.changes
  const isTicked = (c: { itemId: string }) => chosen.some((x) => x.itemId === c.itemId)
  const bigCount = plan?.changes.filter((c) => c.bigMove).length ?? 0
  const flip = (id: string) => {
    const next = new Set(flipped)
    if (!next.delete(id)) next.add(id)
    setFlips({ plan, ids: next })
  }

  const apply = useMutation({
    mutationFn: async () => {
      if (!plan || !chosen.length && !picked.msrp.length) return 0
      setPartialError(null)
      await applyPriceImport(createClient(), supplier.id, chosen, picked.msrp)
      return chosen.length + picked.msrp.length
    },
    onSuccess: (count) => {
      invalidateCatalogue(queryClient)
      queryClient.invalidateQueries({ queryKey: allVendorPricesKey })
      queryClient.invalidateQueries({ queryKey: ['suppliers'] })
      toast.success(`Imported ${count} ${count === 1 ? 'price change' : 'price changes'} for ${supplier.name}`)
      onClose()
    },
    onError: (e) => {
      invalidateCatalogue(queryClient)
      queryClient.invalidateQueries({ queryKey: allVendorPricesKey })
      queryClient.invalidateQueries({ queryKey: ['suppliers'] })
      if (e instanceof PartlySavedError) {
        setPartialError(
          `Saved ${e.saved} of ${chosen.length + picked.msrp.length} price changes before an error. Re-running this import is safe.`,
        )
      } else {
        toast.error('Could not apply price changes')
      }
    },
  })

  const handleFile = async (file: File | undefined) => {
    setFileError(null)
    setPartialError(null)
    if (!file) return
    if (/\.xlsx?$/i.test(file.name)) {
      setHeaders([])
      setRows([])
      setCols({})
      setFileError('Save it as CSV first')
      return
    }
    const text = await file.text()
    const parsed = readPriceFile(text)
    if (!parsed.headers.length) {
      setHeaders([])
      setRows([])
      setCols({})
      setFileError('No columns found in this CSV file')
      return
    }
    setHeaders(parsed.headers)
    setRows(parsed.rows)
    setCols(guessColumns(parsed.headers))
  }

  const skippedCount = plan ? plan.unmatched.length + plan.ambiguous.length + plan.bad.length : 0

  return (
    <>
      <DialogHeader>
        <DialogTitle>Import prices for {supplier.name}</DialogTitle>
        <DialogDescription>
          Upload a CSV price sheet to update {supplier.name}&rsquo;s prices in the catalogue.
        </DialogDescription>
      </DialogHeader>

      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="price-csv-file">Price file (CSV)</Label>
          <input
            id="price-csv-file"
            type="file"
            accept=".csv,text/csv"
            disabled={apply.isPending}
            className="text-sm file:mr-3 file:rounded-md file:border file:border-input file:bg-background file:px-3 file:py-1.5 file:text-sm"
            onChange={(e) => handleFile(e.target.files?.[0])}
          />
          {fileError && <p role="alert" className="text-xs text-destructive">{fileError}</p>}
        </div>

        {headers.length > 0 && (
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1">
              <Label htmlFor="col-part">Part number (required)</Label>
              <select
                id="col-part"
                className={selectClass}
                value={cols.part ?? ''}
                disabled={apply.isPending}
                onChange={(e) => setCols((c) => ({ ...c, part: e.target.value || undefined }))}
              >
                <option value="">Choose column…</option>
                {headers.map((h) => (
                  <option key={h} value={h}>{h}</option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-1">
              <Label htmlFor="col-cost">Cost (required)</Label>
              <select
                id="col-cost"
                className={selectClass}
                value={cols.cost ?? ''}
                disabled={apply.isPending}
                onChange={(e) => setCols((c) => ({ ...c, cost: e.target.value || undefined }))}
              >
                <option value="">Choose column…</option>
                {headers.map((h) => (
                  <option key={h} value={h}>{h}</option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-1">
              <Label htmlFor="col-vendor-part">Vendor part # (optional)</Label>
              <select
                id="col-vendor-part"
                className={selectClass}
                value={cols.vendorPart ?? ''}
                disabled={apply.isPending}
                onChange={(e) => setCols((c) => ({ ...c, vendorPart: e.target.value || undefined }))}
              >
                <option value="">None</option>
                {headers.map((h) => (
                  <option key={h} value={h}>{h}</option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-1">
              <Label htmlFor="col-mfg">Manufacturer (optional)</Label>
              <select
                id="col-mfg"
                className={selectClass}
                value={cols.manufacturer ?? ''}
                disabled={apply.isPending}
                onChange={(e) => setCols((c) => ({ ...c, manufacturer: e.target.value || undefined }))}
              >
                <option value="">None</option>
                {headers.map((h) => (
                  <option key={h} value={h}>{h}</option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-1">
              <Label htmlFor="col-msrp">MSRP (optional)</Label>
              <select
                id="col-msrp"
                className={selectClass}
                value={cols.msrp ?? ''}
                disabled={apply.isPending}
                onChange={(e) => setCols((c) => ({ ...c, msrp: e.target.value || undefined }))}
              >
                <option value="">None</option>
                {headers.map((h) => (
                  <option key={h} value={h}>{h}</option>
                ))}
              </select>
              <p className="text-xs text-muted-foreground">Reference only — never the cost, never on proposals</p>
            </div>
          </div>
        )}

        {plan && (
          <div className="flex flex-col gap-3 rounded-md border p-3 text-sm">
            <p className="font-medium">
              {plan.changes.length} {plan.changes.length === 1 ? 'price change' : 'prices change'},{' '}
              {plan.added} new, {plan.unmatched.length} not in the catalogue, {plan.ambiguous.length} ambiguous,{' '}
              {plan.bad.length} {plan.bad.length === 1 ? 'bad row' : 'bad rows'}
              {plan.unchanged > 0 ? ` (${plan.unchanged} unchanged)` : ''}
              {plan.msrp.length > 0 ? `, ${plan.msrp.length} MSRP ${plan.msrp.length === 1 ? 'update' : 'updates'}` : ''}
            </p>

            {bigCount > 0 && (
              <p role="alert" className="text-xs text-destructive">
                {bigCount} {bigCount === 1 ? 'price moves' : 'prices move'} more than 3x and {bigCount === 1 ? 'is' : 'are'} left
                unticked at the top. Check the sheet (box or per-foot price?) before ticking.
              </p>
            )}

            {plan.changes.length > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b text-left text-muted-foreground">
                      <th className="w-11 py-1 font-medium"><span className="sr-only">Import</span></th>
                      <th className="py-1 pr-2 font-medium">Item</th>
                      <th className="py-1 pr-2 text-right font-medium">Before</th>
                      <th className="py-1 text-right font-medium">After</th>
                    </tr>
                  </thead>
                  <tbody>
                    {/* Big moves sort first and are never cut off. */}
                    {plan.changes.slice(0, Math.max(20, bigCount)).map((c) => (
                      <tr key={c.itemId} className={`border-b last:border-0 ${c.bigMove ? 'bg-destructive/5' : ''}`}>
                        <td className="py-0">
                          <label className="flex size-11 cursor-pointer items-center justify-center">
                            <input type="checkbox" className="size-5" checked={isTicked(c)} disabled={apply.isPending}
                              aria-label={`Import ${c.itemName}`} onChange={() => flip(c.itemId)} />
                          </label>
                        </td>
                        <td className="py-1 pr-2">
                          {c.itemName}
                          {c.bigMove && <span className="block text-destructive">More than 3x</span>}
                        </td>
                        <td className="py-1 pr-2 text-right tabular-nums text-muted-foreground">
                          {c.beforeCents === null ? 'New' : formatUnitCost(c.beforeCents)}
                        </td>
                        <td className="py-1 text-right font-medium tabular-nums">
                          {c.boxCents === null
                            ? formatUnitCost(c.unitCostCents)
                            : <>box {formatUnitCost(c.boxCents)} &rarr; {formatUnitCost(c.unitCostCents)}/ft</>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {plan.changes.length > Math.max(20, bigCount) && (
                  <p className="mt-1 text-xs text-muted-foreground">
                    Showing first {Math.max(20, bigCount)} of {plan.changes.length} changes. The rest are ticked.
                  </p>
                )}
              </div>
            )}

            {skippedCount > 0 && (
              <details className="text-xs">
                <summary className="cursor-pointer font-medium text-muted-foreground">
                  See rows we skipped ({skippedCount})
                </summary>
                <ul className="mt-2 flex max-h-40 flex-col gap-1 overflow-y-auto pl-4 list-disc text-muted-foreground">
                  {plan.unmatched.map((u) => (
                    <li key={`u-${u.row}`}>Row {u.row}: {u.part || '(blank part)'} — not in the catalogue</li>
                  ))}
                  {plan.ambiguous.map((a) => (
                    <li key={`a-${a.row}`}>Row {a.row}: {a.part} — matches {a.count} items</li>
                  ))}
                  {plan.bad.map((b, i) => (
                    <li key={`b-${b.row}-${i}`}>Row {b.row}: {b.reason}</li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        )}

        {partialError && <p role="alert" className="text-xs text-destructive">{partialError}</p>}
      </div>

      <DialogFooter>
        <Button variant="outline" disabled={apply.isPending} onClick={onClose}>
          Cancel
        </Button>
        <Button
          disabled={!plan || chosen.length + picked.msrp.length === 0 || apply.isPending}
          onClick={() => apply.mutate()}
        >
          {apply.isPending
            ? 'Applying…'
            : `Apply ${chosen.length} ${chosen.length === 1 ? 'price change' : 'price changes'}${picked.msrp.length ? ` and ${picked.msrp.length} MSRP` : ''}`}
        </Button>
      </DialogFooter>
    </>
  )
}
