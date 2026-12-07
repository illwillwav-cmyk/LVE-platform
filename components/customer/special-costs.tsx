'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { cn } from 'cn'
import { useId, useState } from 'react'
import { toast } from 'sonner'
import { CustomerPicker, customersQuery } from '@/components/customer-picker'
import { LoadError } from '@/components/load-error'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { CARD_BAR, CARD_BODY, CARD_FRAME, CARD_HEAD, CARD_ROWS } from '@/components/ui/studio-page'
import { customerLabel } from '@/lib/customers'
import { itemsQuery } from '@/lib/library'
import { formatUnitCost, parseUnitCostToCents } from '@/lib/money'
import { matchesAll } from '@/lib/search'
import {
  customerSpecialCostsKey, deleteSpecialCost, fetchSpecialCosts, isExpired, itemSpecialCostsKey, saveSpecialCost, specialCostsKey,
  type SpecialCostRow,
} from '@/lib/special-costs'
import { createClient } from '@/lib/supabase/client'
import { suppliersQuery } from '@/lib/suppliers'

// Office only. One customer's special costs (customer page), or one item's by customer (item form): the same rows from either side.
const control = 'h-11 text-base md:h-8 md:text-sm'
type Draft = { cost: string; supplierId: string; note: string; expires: string }
const blank: Draft = { cost: '', supplierId: '', note: '', expires: '' }

export function SpecialCosts({ by }: { by: { customerId: string } | { itemId: string } }) {
  const uid = useId()
  const queryClient = useQueryClient()
  const byCustomer = 'customerId' in by
  const key = byCustomer ? customerSpecialCostsKey(by.customerId) : itemSpecialCostsKey(by.itemId)
  const rows = useQuery({ queryKey: key, queryFn: () => fetchSpecialCosts(createClient(), by) })
  const items = useQuery({ ...itemsQuery, enabled: byCustomer })
  const customers = useQuery({ ...customersQuery, enabled: !byCustomer })
  const { data: suppliers = [] } = useQuery(suppliersQuery)
  // The other side of each row: items for a customer, customers for an item.
  const others: { id: string; label: string }[] = byCustomer
    ? (items.data ?? []).filter((i) => i.is_active).map((i) => ({ id: i.id, label: [i.name, i.part_number.trim()].filter(Boolean).join(' · ') }))
    : (customers.data ?? []).map((c) => ({ id: c.id, label: customerLabel(c) || 'Unnamed customer' }))
  const labelOf = (r: SpecialCostRow) => {
    const id = byCustomer ? r.item_id : r.customer_id
    if (byCustomer) return others.find((o) => o.id === id)?.label ?? (items.data?.find((i) => i.id === id)?.name || 'Item')
    return others.find((o) => o.id === id)?.label ?? 'Customer'
  }
  const vendorName = (id: string | null) => (id ? suppliers.find((s) => s.id === id)?.name ?? 'Vendor' : 'Any vendor')

  // existing: editing a saved row (its customer or item is fixed); otherId: the picked customer or item, by id.
  const [editing, setEditing] = useState<{ otherId: string | null; existing: boolean; draft: Draft } | null>(null)
  const [itemQuery, setItemQuery] = useState('')
  const today = new Date()
  const refresh = () => queryClient.invalidateQueries({ queryKey: specialCostsKey })

  const save = useMutation({
    mutationFn: async ({ otherId, draft }: { otherId: string; draft: Draft }) => {
      const cents = parseUnitCostToCents(draft.cost)
      await saveSpecialCost(createClient(), {
        customer_id: byCustomer ? by.customerId : otherId,
        item_id: byCustomer ? otherId : by.itemId,
        unit_cost_cents: cents!,
        supplier_id: draft.supplierId || null,
        note: draft.note,
        expires_on: draft.expires || null,
      })
    },
    onSuccess: () => { setEditing(null); toast.success('Special cost saved') },
    onError: () => toast.error('Could not save the special cost'),
    onSettled: refresh,
  })
  const remove = useMutation({
    mutationFn: (r: SpecialCostRow) => deleteSpecialCost(createClient(), r.customer_id, r.item_id),
    onError: () => toast.error('Could not delete the special cost'),
    onSettled: refresh,
  })

  const draft = editing?.draft
  const set = (patch: Partial<Draft>) => setEditing((e) => e && { ...e, draft: { ...e.draft, ...patch } })
  const picked = editing?.otherId ?? null
  const cents = draft ? parseUnitCostToCents(draft.cost) : null
  const costError = draft && draft.cost.trim() && (cents === null || cents < 0) ? 'Enter a cost of 0 or more' : null
  const taken = editing && !editing.existing && picked && rows.data?.some((r) => (byCustomer ? r.item_id : r.customer_id) === picked)
  const ready = !!picked && cents !== null && cents >= 0 && !taken

  return (
    // On the customer page it is a Studio card (title bar, hairline rows); on the item form it stays a plain block.
    <section className={byCustomer ? CARD_FRAME : 'flex flex-col gap-2'} aria-label={byCustomer ? 'Special costs' : 'Special costs by customer'}>
      <div className={byCustomer ? CARD_BAR : 'flex flex-wrap items-center gap-2'}>
        <h2 className={byCustomer ? CARD_HEAD : 'text-sm font-medium'}>{byCustomer ? 'Special costs' : 'Special costs by customer'}</h2>
        {!editing && (
          <Button type="button" size="sm" variant="outline" className="ml-auto min-h-11 md:min-h-8" onClick={() => { setItemQuery(''); setEditing({ otherId: null, existing: false, draft: blank }) }}>
            Add special cost
          </Button>
        )}
      </div>
      {rows.isError && <LoadError what="the special costs" onRetry={() => rows.refetch()} />}
      {rows.data?.length === 0 && !editing && (
        <p className={cn('text-sm text-ink-muted', byCustomer && `${CARD_BODY} max-sm:text-base`)}>
          {byCustomer ? 'No special costs. Estimates for this customer use the normal cost.' : 'No customer has a special cost on this item.'}
        </p>
      )}
      {!!rows.data?.length && (
        <ul className={cn('text-sm', byCustomer ? CARD_ROWS : 'flex flex-col divide-y rounded-md border')}>
          {rows.data.map((r) => {
            const name = labelOf(r)
            const expired = isExpired(r, today)
            return (
              <li key={`${r.customer_id}:${r.item_id}`} data-special-cost={name} className={cn('flex flex-wrap items-center gap-x-3 gap-y-1', byCustomer ? 'py-2 pr-2 pl-4' : 'p-2')}>
                <span className="min-w-0 flex-1 basis-48 font-medium break-words">{name}</span>
                <span className="tabular-nums">{formatUnitCost(Number(r.unit_cost_cents))}</span>
                <span className="text-muted-foreground">{vendorName(r.supplier_id)}</span>
                {r.note && <span className="text-muted-foreground break-words">{r.note}</span>}
                {expired ? <Badge variant="secondary">Expired {r.expires_on}</Badge> : r.expires_on && <span className="text-muted-foreground">Until {r.expires_on}</span>}
                <span className="ml-auto flex gap-1">
                  <Button type="button" size="sm" variant="ghost" className="min-h-11 md:min-h-8" aria-label={`Edit special cost for ${name}`}
                    onClick={() => setEditing({ otherId: byCustomer ? r.item_id : r.customer_id, existing: true, draft: {
                      cost: formatUnitCost(Number(r.unit_cost_cents)), supplierId: r.supplier_id ?? '', note: r.note, expires: r.expires_on ?? '',
                    } })}>
                    Edit
                  </Button>
                  <Button type="button" size="sm" variant="ghost" className="min-h-11 md:min-h-8" aria-label={`Delete special cost for ${name}`}
                    disabled={remove.isPending} onClick={() => remove.mutate(r)}>
                    Delete
                  </Button>
                </span>
              </li>
            )
          })}
        </ul>
      )}
      {editing && draft && (
        <div className={cn('grid gap-3 sm:grid-cols-2', byCustomer ? `${CARD_BODY} border-t border-line2` : 'rounded-md border bg-muted/30 p-3')}>
          <div className="flex flex-col gap-1.5 sm:col-span-2">
            <Label htmlFor={`${uid}-other`}>{byCustomer ? 'Item' : 'Customer'}</Label>
            {editing.existing ? (
              <p id={`${uid}-other`} className="text-sm font-medium">{others.find((o) => o.id === picked)?.label ?? (byCustomer ? 'Item' : 'Customer')}</p>
            ) : byCustomer ? (
              <Command shouldFilter={false} className="rounded-md border" label="Item">
                <CommandInput id={`${uid}-other`} placeholder="Type to find an item" value={itemQuery} onValueChange={setItemQuery} />
                <CommandList className="max-h-48">
                  <CommandEmpty>{items.isPending ? 'Loading…' : 'No item found.'}</CommandEmpty>
                  {others.filter((o) => matchesAll([o.label], itemQuery)).slice(0, 50).map((o) => (
                    <CommandItem key={o.id} value={o.id} data-checked={o.id === picked}
                      onSelect={() => setEditing((e) => e && { ...e, otherId: o.id })}>
                      {o.label}
                    </CommandItem>
                  ))}
                </CommandList>
              </Command>
            ) : (
              <CustomerPicker value={{ customerId: picked, propertyId: null }} refresh={false} site={false}
                onChange={(v) => setEditing((e) => e && { ...e, otherId: v.customerId })} />
            )}
            {!editing.existing && picked && <p className="text-xs text-muted-foreground">Chosen: {others.find((o) => o.id === picked)?.label}</p>}
            {taken && <p className="text-xs text-destructive">This already has a special cost: edit that one.</p>}
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${uid}-cost`}>Special cost</Label>
            <Input id={`${uid}-cost`} className={`${control} tabular-nums`} inputMode="decimal" placeholder="e.g. 150.00"
              aria-invalid={costError ? true : undefined} value={draft.cost} onChange={(e) => set({ cost: e.target.value })} />
            {costError && <p className="text-xs text-destructive">{costError}</p>}
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${uid}-vendor`}>Vendor</Label>
            <select id={`${uid}-vendor`} className={`${control} rounded-lg border border-input bg-transparent px-2`}
              value={draft.supplierId} onChange={(e) => set({ supplierId: e.target.value })}>
              <option value="">Any vendor</option>
              {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${uid}-note`}>Note</Label>
            <Input id={`${uid}-note`} className={control} placeholder="e.g. SPA #1234" value={draft.note} onChange={(e) => set({ note: e.target.value })} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${uid}-expires`}>Expires</Label>
            <Input id={`${uid}-expires`} type="date" className={control} value={draft.expires} onChange={(e) => set({ expires: e.target.value })} />
          </div>
          <div className="flex gap-2 sm:col-span-2">
            <Button type="button" className="min-h-11 md:min-h-8" disabled={!ready || save.isPending}
              onClick={() => save.mutate({ otherId: picked!, draft })}>
              Save special cost
            </Button>
            <Button type="button" variant="ghost" className="min-h-11 md:min-h-8" disabled={save.isPending} onClick={() => setEditing(null)}>
              Cancel
            </Button>
          </div>
        </div>
      )}
    </section>
  )
}
