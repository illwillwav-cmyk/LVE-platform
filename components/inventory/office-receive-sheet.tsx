'use client'

// Office with Receive and adjust stock: Receive items. Rows of item (catalog search, or a part number typed or scanned), quantity and bin, or
// lines pasted from a spreadsheet; an unmatched part can become a catalog item here. Save receives every row into one
// location in one call (receive_inventory). Vendor part numbers and creating an item need See costs (money.costs).
import { cn } from 'cn'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, Check, Plus, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ChangeEvent, type ComponentProps } from 'react'
import { toast } from 'sonner'
import { usePerm } from '@/components/perms'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import {
  crewCatalogKey, fetchCrewCatalogItems, fetchInventoryLocations, inventoryLocationsKey, inventoryStockKey, inventoryTxKey,
  LOCATION_TYPE_LABELS, matchPart, parsePastedLines, receiveInventory, type CrewCatalogItem, type LocationType,
} from '@/lib/inventory'
import { fetchVendorParts, itemCostsKey, vendorPartsKey } from '@/lib/inventory-value'
import { validateItem, toNewItem } from '@/lib/item-form'
import { invalidateCatalogue, newItem } from '@/lib/library'
import { parseUnitCostToCents } from '@/lib/money'
import { createClient } from '@/lib/supabase/client'

// The dialog sits in a portal, outside the Studio page's touch rules: 44 px on phones, tablets and touch screens.
const FIELD = 'h-10 max-lg:h-11 pointer-coarse:h-11 bg-surface max-sm:text-base'
const BTN = 'h-10 max-lg:h-11 pointer-coarse:h-11 max-sm:text-base'
const LABEL = 'text-xs font-medium text-ink-muted max-sm:text-base'

interface Row { key: string; text: string; itemId: string | null; qty: string; bin: string; creating: boolean }
const blankRow = (): Row => ({ key: crypto.randomUUID(), text: '', itemId: null, qty: '1', bin: '', creating: false })
const label = (c: CrewCatalogItem) => (c.part_number ? `${c.name} · ${c.part_number}` : c.name)

export function ReceiveSheet({ onClose }: { onClose: () => void }) {
  const queryClient = useQueryClient()
  const seeCosts = usePerm('money.costs')
  const locations = useQuery({ queryKey: inventoryLocationsKey, queryFn: () => fetchInventoryLocations(createClient()), staleTime: 60_000 })
  const catalogLoad = useQuery({ queryKey: crewCatalogKey, queryFn: () => fetchCrewCatalogItems(createClient()), staleTime: 5 * 60_000 })
  const vendorLoad = useQuery({ queryKey: vendorPartsKey, queryFn: () => fetchVendorParts(createClient()), staleTime: 5 * 60_000, enabled: seeCosts })
  const catalog = useMemo(() => catalogLoad.data ?? [], [catalogLoad.data])
  const byId = useMemo(() => new Map(catalog.map((c) => [c.id, c])), [catalog])
  const byLabel = useMemo(() => new Map(catalog.map((c) => [label(c), c])), [catalog])

  const [chosenLoc, setLocationId] = useState('')
  const locationId = chosenLoc || locations.data?.find((l) => l.location_type === 'warehouse')?.id || ''
  const [rows, setRows] = useState<Row[]>(() => [blankRow()])
  const [paste, setPaste] = useState('')
  const focusOn = (id: string) => document.getElementById(`receive-${id}`)?.focus()
  const newRowFocus = useRef<string | null>(null)   // a line just added: its item field takes focus once rendered
  useEffect(() => {
    if (newRowFocus.current) focusOn(newRowFocus.current)
    newRowFocus.current = null
  }, [rows])

  const resolve = (text: string) => (byLabel.get(text.trim()) ?? matchPart(text, catalog, vendorLoad.data ?? []))?.id ?? null
  const update = (key: string, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)))
  const addRow = () => { const r = blankRow(); newRowFocus.current = `item:${r.key}`; setRows((rs) => [...rs, r]) }
  const addPasted = () => {
    const lines = parsePastedLines(paste)
    if (!lines.length) return toast.error('Paste lines like PART# then a tab or comma then QTY')
    const added = lines.map((l) => ({ ...blankRow(), text: l.part, itemId: resolve(l.part), qty: l.qty === null ? '' : String(l.qty) }))
    // The first, untouched row gives way to the pasted ones.
    setRows((rs) => [...rs.filter((r) => r.text.trim() || r.bin.trim()), ...added])
    setPaste('')
    const missed = added.filter((r) => !r.itemId).length
    toast.success(`Added ${added.length} line${added.length === 1 ? '' : 's'}${missed ? `, ${missed} not in the catalog` : ''}`)
  }

  const filled = rows.filter((r) => r.text.trim())
  const save = useMutation({
    mutationFn: () => {
      if (!locationId) throw new Error('Choose where the items go')
      if (!filled.length) throw new Error('Add an item to receive')
      filled.forEach((r, i) => {
        if (!r.itemId) throw new Error(`Line ${i + 1}: “${r.text.trim()}” is not in the catalog`)
        if (!(Number(r.qty) > 0)) throw new Error(`Line ${i + 1}: enter a quantity greater than 0`)
      })
      return receiveInventory(createClient(), locationId, filled.map((r) => ({ itemId: r.itemId!, quantity: Number(r.qty), bin: r.bin })))
    },
    onSuccess: (n) => {
      queryClient.invalidateQueries({ queryKey: inventoryStockKey })
      queryClient.invalidateQueries({ queryKey: inventoryTxKey })
      toast.success(`Received ${n} line${n === 1 ? '' : 's'}`)
      onClose()
    },
    onError: (e: Error) => toast.error(e.message || 'Couldn’t receive the items'),
  })

  return (
    <Dialog open onOpenChange={(open) => !open && !save.isPending && onClose()}>
      <DialogContent showCloseButton={false}
        className="gap-3 bg-surface sm:max-w-3xl max-sm:h-dvh max-sm:max-h-dvh max-sm:max-w-full max-sm:rounded-none">
        <DialogHeader>
          <DialogTitle className="text-lg font-semibold text-ink">Receive items</DialogTitle>
          <DialogDescription className="text-ink-muted max-sm:text-base">
            Type or scan a part number, or search the catalog. Enter in Qty adds the next line.
          </DialogDescription>
        </DialogHeader>

        <label className="flex flex-col gap-1">
          <span className={LABEL}>Receive into</span>
          <select aria-label="Receive into" className={cn(FIELD, 'rounded-md border border-line px-2 text-sm')}
            value={locationId} onChange={(e) => setLocationId(e.target.value)}>
            <option value="">Choose location…</option>
            {(locations.data ?? []).map((l) => (
              <option key={l.id} value={l.id}>{l.name} ({LOCATION_TYPE_LABELS[l.location_type as LocationType] ?? l.location_type})</option>
            ))}
          </select>
        </label>

        <datalist id="receive-catalog">
          {catalog.map((c) => <option key={c.id} value={label(c)}>{c.manufacturer}</option>)}
        </datalist>

        <div className="hidden grid-cols-[minmax(0,1fr)_6rem_9rem_2.75rem] gap-2 sm:grid">
          <span className={LABEL}>Item or part #</span><span className={LABEL}>Qty</span><span className={LABEL}>Bin</span><span />
        </div>
        <ol className="flex flex-col gap-3 sm:gap-2" aria-label="Lines to receive">
          {rows.map((r, i) => {
            const it = r.itemId ? byId.get(r.itemId) : undefined
            const unmatched = r.text.trim() !== '' && !r.itemId
            const n = i + 1
            return (
              <li key={r.key} className="flex flex-col gap-1.5 max-sm:rounded-lg max-sm:border max-sm:border-line2 max-sm:p-2">
                <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_2.75rem] gap-2 sm:grid-cols-[minmax(0,1fr)_6rem_9rem_2.75rem]">
                  <Input id={`receive-item:${r.key}`} aria-label={`Item, line ${n}`} list="receive-catalog" autoComplete="off"
                    placeholder="Search or scan part #" className={cn(FIELD, 'col-span-3 sm:col-span-1')} aria-invalid={unmatched || undefined}
                    value={r.text} onChange={(e) => update(r.key, { text: e.target.value, itemId: resolve(e.target.value), creating: false })}
                    onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); focusOn(`qty:${r.key}`) } }} />
                  <Input id={`receive-qty:${r.key}`} aria-label={`Quantity, line ${n}`} type="number" inputMode="decimal" min="0" step="any"
                    className={FIELD} value={r.qty} onChange={(e) => update(r.key, { qty: e.target.value })}
                    onKeyDown={(e) => {
                      if (e.key !== 'Enter') return
                      e.preventDefault()
                      const next = rows[i + 1]
                      if (next) focusOn(`item:${next.key}`)
                      else addRow()
                    }} />
                  <Input aria-label={`Bin, line ${n}`} placeholder="Bin" className={FIELD} value={r.bin} onChange={(e) => update(r.key, { bin: e.target.value })} />
                  <Button type="button" variant="ghost" aria-label={`Remove line ${n}`} className={cn(BTN, 'w-11 px-0')}
                    onClick={() => setRows((rs) => (rs.length > 1 ? rs.filter((x) => x.key !== r.key) : [blankRow()]))}>
                    <X className="size-4" />
                  </Button>
                </div>
                {it && r.text !== label(it) && (
                  <p className="flex items-center gap-1.5 text-xs text-ink-muted max-sm:text-base">
                    <Check className="size-3.5 shrink-0 text-status-done" aria-hidden />
                    {[it.name, it.manufacturer, it.part_number].filter(Boolean).join(' · ')}
                  </p>
                )}
                {unmatched && !r.creating && (
                  <p className="flex flex-wrap items-center gap-2 text-xs text-status-prog-ink max-sm:text-base">
                    <AlertTriangle className="size-3.5 shrink-0" aria-hidden />
                    Not in the catalog
                    {seeCosts && (
                      <Button type="button" variant="outline" size="sm" className={BTN} onClick={() => update(r.key, { creating: true })}>
                        Create item
                      </Button>
                    )}
                  </p>
                )}
                {unmatched && r.creating && (
                  <NewItemForm part={r.text.trim()} onCancel={() => update(r.key, { creating: false })}
                    onCreated={(id) => update(r.key, { itemId: id, creating: false })} />
                )}
              </li>
            )
          })}
        </ol>
        <Button type="button" variant="outline" className={cn(BTN, 'self-start')} onClick={addRow}>
          <Plus className="mr-1.5 size-4" /> Add line
        </Button>

        <details className="rounded-lg border border-line2 p-2">
          <summary className="flex min-h-11 cursor-pointer items-center text-sm font-medium text-ink2 max-sm:text-base">Paste from a spreadsheet or packing slip</summary>
          <div className="mt-2 flex flex-col gap-2">
            <textarea aria-label="Pasted lines" rows={4} placeholder={'DC-1\t4\nJ6, 10'} value={paste} onChange={(e) => setPaste(e.target.value)}
              className="w-full rounded-md border border-line bg-surface p-2 font-mono text-sm max-sm:text-base" />
            <Button type="button" variant="outline" className={cn(BTN, 'self-start')} onClick={addPasted}>Add pasted lines</Button>
          </div>
        </details>

        <div className="-mx-4 -mb-4 mt-1 flex flex-wrap items-center justify-end gap-2 border-t border-line2 bg-sunken p-4 max-sm:sticky max-sm:bottom-[-1rem]">
          <span className="mr-auto text-sm text-ink-muted max-sm:text-base">{filled.length} line{filled.length === 1 ? '' : 's'}</span>
          <Button type="button" variant="outline" className={BTN} disabled={save.isPending} onClick={onClose}>Cancel</Button>
          <Button type="button" className={BTN} disabled={save.isPending} onClick={() => save.mutate()}>
            {save.isPending ? 'Receiving…' : 'Receive'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}

// A part the catalog doesn't have, added the way the Items page adds one (items insert; RLS: office only).
function NewItemForm({ part, onCancel, onCreated }: { part: string; onCancel: () => void; onCreated: (id: string) => void }) {
  const queryClient = useQueryClient()
  const [f, setF] = useState({ name: '', manufacturer: '', part_number: part, cost: '', unit: 'ea' })
  const set = (k: keyof typeof f) => (e: ChangeEvent<HTMLInputElement>) => setF((x) => ({ ...x, [k]: e.target.value }))
  const create = useMutation({
    mutationFn: async () => {
      const cents = f.cost.trim() ? parseUnitCostToCents(f.cost) : 0
      if (cents === null) throw new Error('Enter the cost like 12.50')
      const draft = { ...newItem(), name: f.name.trim(), manufacturer: f.manufacturer.trim(), part_number: f.part_number.trim(), unit: f.unit.trim() || 'ea', unit_cost_cents: cents }
      const err = Object.values(validateItem(draft))[0]
      if (err) throw new Error(err)
      const { data, error } = await createClient().from('items').insert(toNewItem(draft)).select('id').single()
      if (error) throw error
      return data.id
    },
    onSuccess: (id) => {
      invalidateCatalogue(queryClient)
      queryClient.invalidateQueries({ queryKey: crewCatalogKey })
      queryClient.invalidateQueries({ queryKey: itemCostsKey })
      toast.success('Added to the catalog')
      onCreated(id)
    },
    onError: (e: Error) => toast.error(e.message || 'Couldn’t add the item'),
  })
  const field = (k: keyof typeof f, name: string, extra?: ComponentProps<typeof Input>) => (
    <label className="flex flex-col gap-1">
      <span className={LABEL}>{name}</span>
      <Input aria-label={`New item ${name.toLowerCase()}`} className={FIELD} value={f[k]} onChange={set(k)} {...extra} />
    </label>
  )
  return (
    <div className="grid grid-cols-2 gap-2 rounded-lg bg-sunken p-2 sm:grid-cols-5">
      <div className="col-span-2">{field('name', 'Name')}</div>
      {field('manufacturer', 'Manufacturer')}
      {field('part_number', 'Part #')}
      {field('cost', 'Cost', { inputMode: 'decimal', placeholder: '0.00' })}
      {field('unit', 'Unit')}
      <div className="col-span-2 flex items-end gap-2 sm:col-span-4">
        <Button type="button" className={BTN} disabled={create.isPending} onClick={() => create.mutate()}>Add to catalog</Button>
        <Button type="button" variant="outline" className={BTN} onClick={onCancel}>Cancel</Button>
      </div>
    </div>
  )
}
