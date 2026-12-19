'use client'

import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Command, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { Input } from '@/components/ui/input'
import { catalogMakers, filterCatalog, type CatalogQuery, type CatalogSort } from '@/lib/catalog-search'
import { deviceLabel, type DeviceType } from '@/lib/device-types'
import type { ComponentRow, LineRow } from '@/lib/estimate-data'
import { lineFromAssembly, lineFromItem, newLine as newLineAt } from '@/lib/estimate-lines'
import type { AssemblyRow, ItemRow } from '@/lib/library'
import { formatUnitCost } from '@/lib/money'
import type { SpecialCostRow } from '@/lib/special-costs'
import { suppliersQuery } from '@/lib/suppliers'

const selectClass = 'h-8 max-w-40 rounded-md border bg-background px-2 text-sm'

// specialCosts: item id → this estimate's customer's unexpired special cost (lib/special-costs.ts), office only;
// anySpecialCosts: every customer's, to spot a line priced for another customer.
export type Library = {
  items: ItemRow[]; assemblies: AssemblyRow[]; specialCosts?: Map<string, number>
  anySpecialCosts?: Pick<SpecialCostRow, 'item_id' | 'unit_cost_cents'>[]
}
export type AddRequest = { filterType: DeviceType; quantity: number; n: number }
type Picks = Omit<CatalogQuery, 'text'>
const noPicks: Picks = { supplierId: null, manufacturer: null, sort: 'best' }

export function AddLineBox({ library, versionId, sectionId, nextSort, quantity: startQty = 1, filterType: onlyType, request, onAdd }: {
  library: Library
  versionId: string
  sectionId: string
  nextSort: number
  quantity?: number // the quantity a new line starts with
  filterType?: DeviceType | null // when set, only items and assemblies of this type are offered
  request?: AddRequest | null // a check's Fix: a new n opens the list on that type, with that quantity, until a pick or Escape
  onAdd: (line: LineRow, components: ComponentRow[]) => void
}) {
  const [open, setOpen] = useState<AddRequest | null>(null)
  const [seen, setSeen] = useState(request?.n)
  if (request && request.n !== seen) {
    setSeen(request.n)
    setOpen(request)
  }
  const [requestQty, setRequestQty] = useState('')
  const [shownFor, setShownFor] = useState<number | undefined>()
  if (open && open.n !== shownFor) {
    setShownFor(open.n)
    setRequestQty(String(open.quantity))
  }
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (open) input.current?.focus()
  }, [open])
  const filterType = open?.filterType ?? onlyType
  const parsed = Number(requestQty)
  const quantity = open ? (Number.isFinite(parsed) && parsed >= 0 ? parsed : open.quantity) : startQty
  const offered = (t: DeviceType | null) => !filterType || t === filterType
  const typed = library.items.filter((i) => i.is_active && offered(i.device_type))
  const typedAssemblies = library.assemblies.filter((a) => a.is_active && offered(a.device_type))
  const [search, setSearch] = useState('')
  // One set of picks per estimate version, held in the query cache (never fetched), so every section's box and the
  // takeoff palette share them and they survive switching views. Vendors are office only: anyone else gets none.
  const queryClient = useQueryClient()
  const picksKey = ['add-line-picks', versionId]
  const { data: saved } = useQuery<Picks>({ queryKey: picksKey, initialData: noPicks, enabled: false, gcTime: Infinity })
  const pick = (patch: Partial<Picks>) => queryClient.setQueryData<Picks>(picksKey, (p = noPicks) => ({ ...p, ...patch }))
  // Only makers with an item of the offered type; a saved maker with none here (a check's Fix) is set aside, not applied.
  const makers = catalogMakers(typed)
  const picks = makers.some(([key]) => key === saved.manufacturer) ? saved : { ...saved, manufacturer: null }
  const { data: suppliers = [] } = useQuery(suppliersQuery)
  const vendorName = new Map(suppliers.map((v) => [v.id, v.name]))
  const items = filterCatalog(typed, { ...picks, text: search }, suppliers)
  // A vendor or manufacturer filter is about items, so assemblies drop out while one is set.
  const words = search.toLowerCase().split(/\s+/).filter(Boolean)
  const assemblies = picks.supplierId || picks.manufacturer
    ? [] : typedAssemblies.filter((a) => words.every((w) => a.name.toLowerCase().includes(w)))

  // A free-text or blank line is Other, or the type a check's Fix asked for (so a Programming lump sum added from
  // rule 16's Fix is Programming/labour, and its dollars stay off the supervisor's BOM).
  const at = { versionId, sectionId, sortOrder: nextSort, quantity }
  const newLine = (patch: Partial<LineRow>) => newLineAt(at, patch)

  function add(line: LineRow, components: ComponentRow[] = []) {
    onAdd(line, components)
    setSearch('')
    setOpen(null)
  }

  // The customer's special cost replaces the item's cost; markup and labour are unchanged.
  const costOf = (i: Pick<ItemRow, 'id' | 'unit_cost_cents'>) => library.specialCosts?.get(i.id) ?? i.unit_cost_cents
  const addItem = (i: ItemRow) => add(lineFromItem(i, at, library.specialCosts?.get(i.id) ?? null))
  function addAssembly(a: AssemblyRow) {
    const { line, components } = lineFromAssembly(a, at, costOf)
    add(line, components)
  }

  const text = search.trim()
  return (
    <div className="mt-1 flex flex-wrap items-start gap-2">
      <Button size="sm" onClick={() => input.current?.focus()}>
        <Plus /> Add line
      </Button>
      {/* Filtered here (filterCatalog), so cmdk only handles the keyboard. */}
      <Command shouldFilter={false} className="max-w-xl flex-1 basis-64 border"
        onKeyDown={(e) => { if (e.key === 'Escape' && open) setOpen(null) }}>
        <CommandInput ref={input} placeholder="Add item, assembly or a free-text line…" value={search} onValueChange={setSearch} />
        {(text || open) && (
          <CommandList>
            {items.length > 0 && (
              <CommandGroup heading="Items">
                {items.map((i) => {
                  const made = [i.manufacturer.trim(), i.part_number.trim()].filter(Boolean).join(' · ')
                  const vendor = i.supplier_id && vendorName.get(i.supplier_id)
                  return (
                    <CommandItem key={i.id} value={`item ${i.id}`} onSelect={() => addItem(i)}>
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="truncate">{i.name}</span>
                        {(made || vendor) && (
                          <span className="truncate text-xs text-muted-foreground">{[made, vendor].filter(Boolean).join(' — ')}</span>
                        )}
                      </span>
                      <span className="shrink-0 tabular-nums text-muted-foreground">
                        {library.specialCosts?.has(i.id) && 'Special cost '}{formatUnitCost(costOf(i))}
                      </span>
                    </CommandItem>
                  )
                })}
              </CommandGroup>
            )}
            {assemblies.length > 0 && (
              <CommandGroup heading="Assemblies">
                {assemblies.map((a) => (
                  <CommandItem key={a.id} value={`assembly ${a.id}`} onSelect={() => addAssembly(a)}>
                    {a.name}
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
            {(text || picks.supplierId || picks.manufacturer) && (typed.length > 0 || typedAssemblies.length > 0)
              && items.length === 0 && assemblies.length === 0 && (
              <p className="px-2 py-1.5 text-sm text-muted-foreground">No catalogue item matches.</p>
            )}
            {filterType && typed.length === 0 && typedAssemblies.length === 0 && (
              <p className="px-2 py-1.5 text-sm text-muted-foreground">
                No catalogue items are typed as {deviceLabel(filterType)} yet. Type and confirm them in Items, or type a name to add a free-text line.
              </p>
            )}
            {/* Always last, so Enter picks a match when there is one and the free text otherwise. */}
            {text && (
              <CommandItem forceMount value="free text" onSelect={() => add(newLine({ description: text, device_type: filterType ?? 'other' }))}>
                Add “{text}” as a free-text line
              </CommandItem>
            )}
          </CommandList>
        )}
      </Command>
      <select aria-label="Vendor" className={selectClass} value={picks.supplierId ?? ''}
        onChange={(e) => pick({ supplierId: e.target.value || null })}>
        <option value="">All</option>
        <option value="none">No vendor</option>
        {suppliers.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
      </select>
      <select aria-label="Manufacturer" className={selectClass} value={picks.manufacturer ?? ''}
        onChange={(e) => pick({ manufacturer: e.target.value || null })}>
        <option value="">All</option>
        {makers.map(([key, name]) => <option key={key} value={key}>{name}</option>)}
      </select>
      <select aria-label="Sort" className={selectClass} value={picks.sort} onChange={(e) => pick({ sort: e.target.value as CatalogSort })}>
        <option value="best">Best match</option>
        <option value="vendor">Vendor</option>
        <option value="manufacturer">Manufacturer</option>
        <option value="cost">Lowest cost</option>
      </select>
      {open && (
        <label className="flex items-center gap-2 text-sm">
          Quantity
          <Input aria-label="Quantity of the new line" className="h-8 w-24 text-right tabular-nums" inputMode="decimal"
            value={requestQty} onChange={(e) => setRequestQty(e.target.value)}
            onKeyDown={(e) => e.key === 'Escape' && setOpen(null)} />
        </label>
      )}
      <Button size="sm" variant="outline" onClick={() => add(newLine({}))}>
        Add blank line
      </Button>
    </div>
  )
}
