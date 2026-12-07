'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'
import { LoadError } from '@/components/load-error'
import { PriceImportDialog } from '@/components/library/price-import-dialog'
import { PricingRequestDialog } from '@/components/library/pricing-request-dialog'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { CARD_BODY, CARD_ROWS, EmptyState, StudioCard } from '@/components/ui/studio-page'
import { invalidateCatalogue } from '@/lib/library'
import { createClient } from '@/lib/supabase/client'
import { addSupplier, deleteSupplier, isValidVendorEmail, renameSupplier, setSupplierEmail, type SupplierRow } from '@/lib/suppliers'

type VendorWithCount = SupplierRow & { items: { count: number }[] }

// Under the suppliers key, so adding a vendor anywhere (the item form too) refreshes this list.
const vendorCountsQuery = {
  queryKey: ['suppliers', 'counts'],
  queryFn: async (): Promise<VendorWithCount[]> => {
    const { data, error } = await createClient().from('suppliers').select('*, items:items!items_supplier_id_fkey(count)').order('name')
    if (error) throw error
    return data
  },
}

export function VendorsTab() {
  const queryClient = useQueryClient()
  const load = useQuery(vendorCountsQuery)
  const [name, setName] = useState('')
  const [deleting, setDeleting] = useState<SupplierRow | null>(null)
  const [importing, setImporting] = useState<SupplierRow | null>(null)
  const [requesting, setRequesting] = useState<string | null>(null)
  const [emailErrors, setEmailErrors] = useState<Record<string, string>>({})
  // A deleted or renamed vendor changes what the Items page shows.
  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['suppliers'] })
    invalidateCatalogue(queryClient)
  }

  const add = useMutation({
    mutationFn: addSupplier,
    onSuccess: (row) => {
      setName('')
      // addSupplier hands back the existing vendor for a name already there (ignoring case and spaces).
      if (load.data?.some((v) => v.id === row.id)) toast.info(`${row.name} is already a vendor`)
    },
    onError: (e) => toast.error(`Could not add the vendor: ${e.message}`),
    onSettled: refresh,
  })
  const rename = useMutation({
    mutationFn: ({ id, name }: { id: string; name: string }) => renameSupplier(id, name),
    onError: (e) => toast.error(`Could not rename the vendor: ${e.message}`),
    onSettled: refresh,
  })
  const saveEmail = useMutation({
    mutationFn: ({ id, email }: { id: string; email: string }) => setSupplierEmail(id, email),
    onError: (e) => toast.error(`Could not save vendor email: ${e.message}`),
    onSettled: refresh,
  })
  const remove = useMutation({
    mutationFn: deleteSupplier,
    onSuccess: () => setDeleting(null),
    onError: () => toast.error('Could not delete the vendor'),
    onSettled: refresh,
  })

  if (load.isError && !load.data) return <LoadError what="vendors" onRetry={() => load.refetch()} />
  return (
    <StudioCard title="Vendors" count={load.data?.length}>
      <form
        className={`${CARD_BODY} flex gap-2 border-b border-line2`}
        onSubmit={(e) => {
          e.preventDefault()
          add.mutate(name)
        }}
      >
        <Input aria-label="New vendor name" placeholder="Vendor name" className="bg-surface sm:max-w-80 max-sm:h-11 max-sm:text-base pointer-coarse:h-11" value={name} onChange={(e) => setName(e.target.value)} />
        <Button type="submit" variant="outline" disabled={!name.trim() || add.isPending}>
          Add vendor
        </Button>
      </form>
      {load.isPending && <EmptyState>Loading…</EmptyState>}
      {load.data?.length === 0 && <EmptyState>No vendors yet.</EmptyState>}
      {!!load.data?.length && <ul className={CARD_ROWS}>
        {load.data?.map((v) => (
          <li key={v.id} className="flex flex-col gap-1 py-2.5 pr-4 pl-[18px]">
            <div className="flex flex-wrap items-center gap-2">
              {/* Keyed by name so a rename from elsewhere shows; a refused one puts the saved name back. */}
              <Input
                key={v.name}
                aria-label={`Rename ${v.name}`}
                className="min-w-36 flex-1"
                defaultValue={v.name}
                onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
                onBlur={(e) => {
                  const input = e.target
                  if (input.value.trim() !== v.name) rename.mutate({ id: v.id, name: input.value }, { onError: () => { input.value = v.name } })
                }}
              />
              <Input
                key={`${v.id}-email-${v.email}`}
                aria-label={`Email for ${v.name}`}
                placeholder="orders@vendor.com"
                type="email"
                className="min-w-48 flex-1"
                defaultValue={v.email}
                onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
                onBlur={(e) => {
                  const val = e.target.value.trim()
                  if (!isValidVendorEmail(val)) {
                    setEmailErrors((prev) => ({ ...prev, [v.id]: 'Enter an email like orders@adi.com' }))
                    return
                  }
                  setEmailErrors((prev) => {
                    if (!(v.id in prev)) return prev
                    const next = { ...prev }
                    delete next[v.id]
                    return next
                  })
                  if (val !== v.email) saveEmail.mutate({ id: v.id, email: val })
                }}
              />
              <span className="shrink-0 font-mono text-xs text-ink-muted max-sm:text-base">
                {v.items[0]?.count ?? 0} {v.items[0]?.count === 1 ? 'item' : 'items'}
              </span>
              <Button size="sm" variant="outline" onClick={() => setImporting(v)}>
                Import prices
              </Button>
              <Button size="sm" variant="outline" onClick={() => setRequesting(v.id)}>
                Request new pricing
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setDeleting(v)}>
                Delete
              </Button>
            </div>
            {emailErrors[v.id] && <p role="alert" className="text-xs text-destructive">{emailErrors[v.id]}</p>}
          </li>
        ))}
      </ul>}
      {requesting && <PricingRequestDialog supplierId={requesting} onClose={() => setRequesting(null)} />}
      <PriceImportDialog supplier={importing} open={!!importing} onClose={() => setImporting(null)} />
      <Dialog open={!!deleting} onOpenChange={(o) => !o && !remove.isPending && setDeleting(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete vendor “{deleting?.name}”?</DialogTitle>
            <DialogDescription>Items from {deleting?.name} will have no vendor.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" disabled={remove.isPending} onClick={() => setDeleting(null)}>
              Cancel
            </Button>
            <Button variant="destructive" disabled={remove.isPending} onClick={() => remove.mutate(deleting!.id)}>
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </StudioCard>
  )
}
