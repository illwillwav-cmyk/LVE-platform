'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'
import { ItemForm } from '@/components/library/item-form'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { cleanCapacities, foldedErrorMessage, toItemPatch, toNewItem, validateItem, type ItemDraft } from '@/lib/item-form'
import { newItem, type ItemRow } from '@/lib/library'
import { vendorGoneMessage } from '@/lib/suppliers'
import { createClient } from '@/lib/supabase/client'
import { useIsPhone } from '@/lib/use-is-phone'
import { allVendorPricesKey, fetchVendorPrices, syncVendorPrices, vendorPricesForItemKey, type VendorPriceDraft } from '@/lib/vendor-prices'

// The Items page's side panel: the item form in a sheet on the right, full screen on a phone. No item = "New item".
export function ItemPanel({ item, open, onClose }: { item: ItemRow | null; open: boolean; onClose: () => void }) {
  const [saving, setSaving] = useState(false)
  return (
    <Dialog open={open} onOpenChange={(o) => !o && !saving && onClose()}>
      <DialogContent className="top-0 right-0 left-auto h-dvh max-h-dvh w-full max-w-full translate-x-0 translate-y-0 content-start rounded-none md:w-[36rem] md:max-w-[36rem] sm:max-w-full">
        {/* Keyed so each opening starts from a fresh draft. */}
        {open && <ItemPanelBody key={item?.id ?? 'new'} item={item} onClose={onClose} onSaving={setSaving} />}
      </DialogContent>
    </Dialog>
  )
}

function ItemPanelBody({ item, onClose, onSaving }: { item: ItemRow | null; onClose: () => void; onSaving: (s: boolean) => void }) {
  const queryClient = useQueryClient()
  const [draft, setDraft] = useState<ItemDraft>(() => item ?? newItem())
  const pricesQuery = useQuery({
    queryKey: vendorPricesForItemKey(item?.id ?? ''),
    queryFn: () => fetchVendorPrices(createClient(), item!.id),
    enabled: !!item,
  })
  // The rows the edit started from are kept with it: a save removes only rows the user saw and took out, never ones that
  // loaded or arrived after the edit began.
  const initialPrices = pricesQuery.data ?? []
  const [edit, setEdit] = useState<{ base: typeof initialPrices; rows: VendorPriceDraft[] } | null>(null)
  const editedPrices = edit?.rows ?? null
  const setEditedPrices = (rows: VendorPriceDraft[]) => setEdit((e) => ({ base: e?.base ?? initialPrices, rows }))
  const vendorPrices: VendorPriceDraft[] = editedPrices ?? initialPrices
  const errors = validateItem(draft)
  const isPhone = useIsPhone()
  const foldedError = foldedErrorMessage(errors)
  const badVendorPrice = vendorPrices.some((p) => !Number.isFinite(p.unit_cost_cents) || p.unit_cost_cents < 0)

  const save = useMutation({
    mutationFn: async () => {
      const clean = cleanCapacities(draft, item)
      const db = createClient()
      const table = db.from('items')
      if (!item) {
        const { data, error } = await table.insert(toNewItem(clean)).select('id').single()
        if (error) throw error
        if (vendorPrices.length > 0) {
          await syncVendorPrices(db, data.id, [], vendorPrices)
        }
        return
      }
      if (editedPrices !== null) {
        await syncVendorPrices(db, item.id, edit!.base, editedPrices)
      }
      const patch = toItemPatch(item, clean)
      if (!Object.keys(patch).length) return
      const { data, error } = await table.update(patch).eq('id', item.id).select('id')
      if (error) throw error
      if (!data.length) throw new Error('Not saved')
    },
    onMutate: () => onSaving(true),
    onSuccess: () => {
      toast.success(item ? 'Item saved' : 'Item added')
      onClose()
    },
    onError: (e) => toast.error(vendorGoneMessage(e) ?? (item ? 'Could not save the item' : 'Could not add the item')),
    // Assemblies carry their items' costs, so both lists reload.
    onSettled: () => {
      onSaving(false)
      queryClient.invalidateQueries({ queryKey: ['items'] })
      queryClient.invalidateQueries({ queryKey: ['assemblies'] })
      queryClient.invalidateQueries({ queryKey: ['suppliers'] })
      queryClient.invalidateQueries({ queryKey: allVendorPricesKey })
    },
  })

  return (
    <>
      <DialogHeader>
        <DialogTitle>{item ? item.name || 'Unnamed item' : 'New item'}</DialogTitle>
        <DialogDescription>
          {item ? 'Other estimates are not repriced. Lines added from now on use these values.' : 'Adds an item to the catalog.'}
        </DialogDescription>
      </DialogHeader>
      <ItemForm
        value={draft}
        onChange={setDraft}
        errors={errors}
        disabled={save.isPending}
        vendorPrices={vendorPrices}
        onVendorPricesChange={setEditedPrices}
      />
      {/* Stays on screen while the form scrolls, so a phone can save with only the essentials filled in. */}
      <DialogFooter className="sticky -bottom-4 z-10 bg-popover">
        <Button variant="outline" className="min-h-11 md:min-h-8" disabled={save.isPending} onClick={onClose}>
          Cancel
        </Button>
        <Button className="min-h-11 md:min-h-8" disabled={save.isPending || Object.keys(errors).length > 0 || badVendorPrice} onClick={() => save.mutate()}>
          Save item
        </Button>
        {/* Last in the reversed footer, so it sits just above the buttons on a phone. */}
        {isPhone && foldedError && <p role="status" className="text-sm text-destructive">{foldedError}</p>}
      </DialogFooter>
    </>
  )
}
