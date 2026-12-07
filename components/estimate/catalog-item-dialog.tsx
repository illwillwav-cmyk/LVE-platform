'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'
import { ItemForm } from '@/components/library/item-form'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import type { EstimateEdit, LineRow } from '@/lib/estimate-data'
import { cleanCapacities, foldedErrorMessage, itemPatchFromLine, lineDifferences, linePatchFromItem, toItemPatch, toNewItem, validateItem, type ItemDraft } from '@/lib/item-form'
import { itemFromLine, type ItemRow, type LabourClassRow } from '@/lib/library'
import { vendorGoneMessage } from '@/lib/suppliers'
import { formatLabourPerUnit, formatUnitCost } from '@/lib/money'
import { createClient } from '@/lib/supabase/client'
import { useIsPhone } from '@/lib/use-is-phone'
import { allVendorPricesKey, fetchVendorPrices, syncVendorPrices, vendorPricesForItemKey, type VendorPriceDraft } from '@/lib/vendor-prices'

type Props = {
  line: LineRow | undefined
  items: ItemRow[]
  classes: LabourClassRow[]
  readOnly: boolean // locked or old version: the catalog can change, the line cannot
  specialCosts?: Map<string, number> // item id → the estimate customer's special cost
  onClose: () => void
  edit: (e: EstimateEdit) => void
}

// An item line's "Add to catalog" (a one-off line) or "Catalog item" (a line from the catalog): the item form in a popup.
export function CatalogItemDialog(props: Props) {
  const { line, items, onClose } = props
  // A locked version's line cannot be linked, so the item added from it is remembered here: opening it again edits that item
  // instead of adding a copy.
  const [added, setAdded] = useState<Record<string, string>>({})
  const itemId = line && (line.item_id ?? added[line.id])
  const item = itemId ? items.find((i) => i.id === itemId) : undefined
  const [saving, setSaving] = useState(false)
  return (
    <Dialog open={!!line} onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        {/* Keyed so each line opens with a fresh draft. */}
        {line && (!itemId || item
          ? <CatalogItemBody key={`${line.id} ${itemId}`} {...props} line={line} item={item} onSaving={setSaving}
              onAdded={(id) => setAdded((a) => ({ ...a, [line.id]: id }))} />
          : <p className="text-sm text-muted-foreground">The catalog item is still loading.</p>)}
      </DialogContent>
    </Dialog>
  )
}

function CatalogItemBody({ line, item, classes, readOnly, specialCosts, onClose, edit, onSaving, onAdded }: Props & {
  line: LineRow; item: ItemRow | undefined; onSaving: (s: boolean) => void; onAdded: (id: string) => void
}) {
  const queryClient = useQueryClient()
  // The item as it was on opening: the save sends only what was changed here, so a refetch while open cannot undo others' edits.
  const [base] = useState(item)
  const [draft, setDraft] = useState<ItemDraft>(() => item ?? itemFromLine(line))
  const [alsoLine, setAlsoLine] = useState(true)
  const pricesQuery = useQuery({
    queryKey: vendorPricesForItemKey(base?.id ?? ''),
    queryFn: () => fetchVendorPrices(createClient(), base!.id),
    enabled: !!base,
  })
  // The rows the edit started from are kept with it: a save removes only rows the user saw and took out, never ones that
  // loaded or arrived after the edit began.
  const initialPrices = pricesQuery.data ?? []
  const [priceEdit, setPriceEdit] = useState<{ base: typeof initialPrices; rows: VendorPriceDraft[] } | null>(null)
  const editedPrices = priceEdit?.rows ?? null
  const setEditedPrices = (rows: VendorPriceDraft[]) => setPriceEdit((e) => ({ base: e?.base ?? initialPrices, rows }))
  const vendorPrices: VendorPriceDraft[] = editedPrices ?? initialPrices
  const errors = validateItem(draft)
  const isPhone = useIsPhone()
  const foldedError = foldedErrorMessage(errors)
  const badVendorPrice = vendorPrices.some((p) => !Number.isFinite(p.unit_cost_cents) || p.unit_cost_cents < 0)

  const className = (id: string | null) => classes.find((c) => c.id === id)?.name ?? 'None'
  const shown = (f: string, v: unknown) =>
    f === 'unit_cost_cents' ? formatUnitCost(v as number) : f === 'labour_hours_per_unit' ? formatLabourPerUnit(v as number)
      : f === 'labour_class_id' ? className(v as string | null) : String(v)
  const specialCost = item ? specialCosts?.get(item.id) : undefined
  const differences = item ? lineDifferences(line, item, specialCost) : []
  const hints = item ? Object.fromEntries(differences.map((d) => [d.field, `This line: ${shown(d.field, d.line)}`])) : undefined
  // The old "Update catalog item": the line's own cost, hours and labor class into the form.
  const takeLine = () => setDraft((d) => ({ ...d, ...itemPatchFromLine(differences) }))

  const save = useMutation({
    mutationFn: async () => {
      const clean = cleanCapacities(draft, base)
      const db = createClient()
      const table = db.from('items')
      if (!base) {
        const { data, error } = await table.insert(toNewItem(clean)).select('id').single()
        if (error) throw error
        if (vendorPrices.length > 0) {
          await syncVendorPrices(db, data.id, [], vendorPrices)
        }
        return { ...clean, id: data.id }
      } else {
        if (editedPrices !== null) {
          await syncVendorPrices(db, base.id, priceEdit!.base, editedPrices)
        }
        const patch = toItemPatch(base, clean)
        if (Object.keys(patch).length) {
          const { data, error } = await table.update(patch).eq('id', base.id).select('id')
          if (error) throw error
          if (!data.length) throw new Error('Not saved')
        }
      }
      return clean
    },
    onMutate: () => onSaving(true),
    onSuccess: (clean) => {
      // The item is saved, so the line can point at it or take its values; a refused line edit is reported by the editor's own save toast.
      if (!base) onAdded(clean.id!)
      if (!readOnly) {
        if (!base) edit({ type: 'line.update', id: line.id, patch: { item_id: clean.id! } })
        else if (alsoLine) edit({ type: 'line.update', id: line.id, patch: linePatchFromItem(clean, specialCost) })
      }
      toast.success(base ? 'Catalog item saved' : 'Added to the catalog')
      onClose()
    },
    onError: (e) => toast.error(vendorGoneMessage(e) ?? (base ? 'Could not save the catalog item' : 'Could not add to the catalog')),
    // Assemblies carry their items' costs, so both lists reload for the add-line search and the library pages.
    onSettled: () => {
      onSaving(false)
      queryClient.invalidateQueries({ queryKey: ['items'] })
      queryClient.invalidateQueries({ queryKey: ['assemblies'] })
      queryClient.invalidateQueries({ queryKey: ['suppliers'] })
      queryClient.invalidateQueries({ queryKey: allVendorPricesKey })
    },
  })

  const locked = 'This version is locked, so the line stays as it is.'
  return (
    <>
      <DialogHeader>
        <DialogTitle>{item ? `Catalog item “${item.name}”` : `Add “${line.description.trim()}” to the catalog`}</DialogTitle>
        <DialogDescription>
          {item
            ? `Other estimates are not repriced. Lines added from now on use these values.${readOnly ? ` ${locked}` : ''}`
            : readOnly ? locked : 'Saving adds this item to the catalog and links this line to it.'}
        </DialogDescription>
      </DialogHeader>
      {differences.some((d) => d.field !== 'unit') && (
        <Button variant="outline" size="sm" className="self-start" disabled={save.isPending} onClick={takeLine}>
          Use this line&rsquo;s values
        </Button>
      )}
      <ItemForm
        value={draft}
        onChange={setDraft}
        errors={errors}
        hints={hints}
        disabled={save.isPending}
        vendorPrices={vendorPrices}
        onVendorPricesChange={setEditedPrices}
        msrpReadOnly
      />
      {item && !readOnly && (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="size-4" checked={alsoLine} disabled={save.isPending} onChange={(e) => setAlsoLine(e.target.checked)} />
          Also use these values on this line
        </label>
      )}
      <DialogFooter>
        <Button variant="outline" disabled={save.isPending} onClick={onClose}>
          Cancel
        </Button>
        <Button disabled={save.isPending || Object.keys(errors).length > 0 || badVendorPrice} onClick={() => save.mutate()}>
          Save
        </Button>
        {/* Last in the reversed footer, so it sits just above the buttons on a phone. */}
        {isPhone && foldedError && <p role="status" className="text-sm text-destructive">{foldedError}</p>}
      </DialogFooter>
    </>
  )
}
