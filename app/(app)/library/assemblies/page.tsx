'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { AgGridReact } from 'ag-grid-react'
import { defaultFilter } from 'cmdk'
import { useEffect, useMemo, useRef, useState } from 'react'
import { DataGrid, type GridColumn } from '@/components/data-grid'
import { CatalogTabs } from '@/components/library/catalog-tabs'
import { TagInput } from '@/components/library/tag-input'
import { LoadError } from '@/components/load-error'
import { Button } from '@/components/ui/button'
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { Input } from '@/components/ui/input'
import { DEVICE_TYPES } from '@/lib/device-types'
import {
  assembliesQuery, itemsQuery, newItemNamed, patchItemInAssemblies,
  type AssemblyLine, type AssemblyRow, type ItemPatch, type ItemRow,
} from '@/lib/library'
import { formatHours, formatUnitCost } from '@/lib/money'
import { optimisticMutationOptions, useOptimisticData } from '@/lib/optimistic'
import { assemblyUnit } from '@/lib/pricing'
import { createClient } from '@/lib/supabase/client'

// One edit = change/add an assembly, change/add/remove one of its item rows, or change a part's catalogue item.
// createItem: the row's item is new too, and is saved to the catalogue before the row.
type Edit =
  | { kind: 'assembly'; id: string; patch: Omit<Partial<AssemblyRow>, 'assembly_items'>; insert?: AssemblyRow }
  | { kind: 'line'; assemblyId: string; id: string; patch?: Partial<AssemblyLine>; insert?: AssemblyLine; createItem?: boolean; remove?: boolean }
  | { kind: 'item'; id: string; patch: ItemPatch }

const itemLabels = { unit: 'unit', unit_cost_cents: 'unit cost', labour_hours_per_unit: 'labor hours' }
const touchesCatalogue = (e: Edit) => e.kind === 'item' || (e.kind === 'line' && !!e.createItem)

// The "Create" row of the item search: always offered and, with the lowest score there is, always last.
const createValue = 'create-new-item'
const searchFilter = (value: string, search: string, keywords?: string[]) =>
  value === createValue ? Number.MIN_VALUE : defaultFilter(value, search, keywords)

const apply = (rows: AssemblyRow[], e: Edit): AssemblyRow[] => {
  if (e.kind === 'assembly') {
    return e.insert && !rows.some((r) => r.id === e.insert!.id)
      ? [...rows, e.insert]
      : rows.map((r) => (r.id === e.id ? { ...r, ...e.patch } : r))
  }
  if (e.kind === 'item') return patchItemInAssemblies(rows, e.id, e.patch)
  return rows.map((r) => {
    if (r.id !== e.assemblyId) return r
    const lines = r.assembly_items
    if (e.remove) return { ...r, assembly_items: lines.filter((l) => l.id !== e.id) }
    if (e.insert) return lines.some((l) => l.id === e.id) ? r : { ...r, assembly_items: [...lines, e.insert] }
    return { ...r, assembly_items: lines.map((l) => (l.id === e.id ? { ...l, ...e.patch } : l)) }
  })
}

const rollup = (lines: AssemblyLine[]) =>
  assemblyUnit(
    lines.map((l) => ({
      quantityPer: l.quantity,
      unitCostCents: l.items.unit_cost_cents,
      labourHoursPerUnit: l.items.labour_hours_per_unit,
      labourClassId: l.items.labour_class_id,
    })),
  )

type GridRow = { id: string; item_id: string; name: string; quantity: number } & Required<ItemPatch>

const columns: GridColumn<GridRow>[] = [
  { field: 'name', headerName: 'Item', editable: false, minWidth: 140, pinOnPhone: true },
  { field: 'quantity', headerName: 'Quantity', kind: 'number', scale: 3, width: 120 },
  { field: 'unit', headerName: 'Unit', width: 90 },
  { field: 'unit_cost_cents', headerName: 'Unit cost', kind: 'unitCost', scale: 4, width: 120 },
  { field: 'labour_hours_per_unit', headerName: 'Labor/unit', kind: 'labour', scale: 4, width: 120 },
]

export default function AssembliesPage() {
  const queryClient = useQueryClient()
  const load = useQuery(assembliesQuery)
  const { data: allItems, ...itemsLoad } = useQuery(itemsQuery)
  const assemblies = useOptimisticData<AssemblyRow[], Edit>(['assemblies'], ['assemblies-edit'], apply)
  const { mutate } = useMutation({
    // The Items page and the estimate's add-line search read the catalogue from their own cache.
    onSettled: (_data, _error, e) => {
      if (touchesCatalogue(e)) queryClient.invalidateQueries({ queryKey: ['items'] })
    },
    ...optimisticMutationOptions<AssemblyRow[], Edit>({
      queryClient,
      queryKey: ['assemblies'],
      mutationKey: ['assemblies-edit'],
      apply,
      mutationFn: async (e) => {
        const sb = createClient()
        if (e.kind === 'assembly') {
          const { assembly_items: _lines, ...row } = e.insert ?? ({} as AssemblyRow)
          void _lines
          const q = e.insert ? sb.from('assemblies').insert(row) : sb.from('assemblies').update(e.patch).eq('id', e.id)
          const { data, error } = await q.select('id')
          if (error) throw error
          if (data.length !== 1) throw new Error('Not saved')
          return
        }
        if (e.kind === 'item') {
          const { data, error } = await sb.from('items').update(e.patch).eq('id', e.id).select('id')
          if (error) throw error
          if (data.length !== 1) throw new Error('Not saved')
          return
        }
        const table = sb.from('assembly_items')
        let q
        if (e.remove) q = table.delete().eq('id', e.id)
        else if (e.insert) {
          const { items: item, ...row } = e.insert
          if (e.createItem) {
            // shortcut: two requests, so if the row then fails the new item stays in the catalogue without it; one database function if that ever matters.
            const { error } = await sb.from('items').insert(item)
            if (error) throw error
          }
          q = table.insert(row)
        } else q = table.update({ quantity: e.patch!.quantity }).eq('id', e.id)
        const { data, error } = await q.select('id')
        if (error) throw error
        if (data.length !== 1) throw new Error('Not saved')
      },
      errorMessage: (e) =>
        e.kind === 'assembly'
          ? e.insert ? 'Could not add assembly' : 'Could not save assembly'
          : e.kind === 'item'
            ? `Could not save ${itemLabels[Object.keys(e.patch)[0] as keyof ItemPatch]}`
            : e.remove ? 'Could not remove item' : e.insert ? 'Could not add item' : 'Could not save quantity',
    }),
  })

  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [ticked, setTicked] = useState<string[]>([])
  // Tag chips filter the list: an assembly shows when it has every chosen tag.
  const [tagFilter, setTagFilter] = useState<string[]>([])
  // a chosen tag keeps its chip even when no assembly has it any more, so the filter can always be switched off
  const allTags = useMemo(() => [...new Set([...(assemblies ?? []).flatMap((a) => a.tags), ...tagFilter])].sort(), [assemblies, tagFilter])
  const shown = assemblies?.filter((a) => tagFilter.every((t) => a.tags.includes(t)))
  const selected = assemblies?.find((a) => a.id === selectedId)
  const lines = useMemo(() => [...(selected?.assembly_items ?? [])].sort((a, b) => a.sort_order - b.sort_order), [selected])
  const rows = useMemo<GridRow[]>(
    () =>
      lines.map((l) => ({
        id: l.id,
        item_id: l.item_id,
        name: l.items.name,
        quantity: l.quantity,
        unit: l.items.unit,
        unit_cost_cents: l.items.unit_cost_cents,
        labour_hours_per_unit: l.items.labour_hours_per_unit,
      })),
    [lines],
  )

  const [search, setSearch] = useState('')
  const createName = search.trim()
  // A part created on the spot gets the cursor in its Unit cost cell (same way the Items page focuses a new item).
  const gridRef = useRef<AgGridReact<GridRow>>(null)
  const [focusId, setFocusId] = useState<string | null>(null)
  useEffect(() => {
    const api = gridRef.current?.api
    const node = focusId ? api?.getRowNode(focusId) : undefined
    if (!api || node?.rowIndex == null) return
    api.ensureIndexVisible(node.rowIndex)
    api.setFocusedCell(node.rowIndex, 'unit_cost_cents')
    setFocusId(null)
  }, [focusId, rows])

  function addAssembly() {
    const insert: AssemblyRow = {
      id: crypto.randomUUID(),
      created_at: new Date().toISOString(),
      name: 'New assembly',
      category: '',
      description: '',
      is_active: true,
      device_type: null,
      tags: [],
      assembly_items: [],
    }
    mutate({ kind: 'assembly', id: insert.id, patch: {}, insert })
    setSelectedId(insert.id)
  }

  function addItem(item: ItemRow, createItem = false) {
    if (!selected) return
    const insert: AssemblyLine = {
      id: crypto.randomUUID(),
      created_at: new Date().toISOString(),
      assembly_id: selected.id,
      item_id: item.id,
      quantity: 1,
      sort_order: Math.max(0, ...lines.map((l) => l.sort_order)) + 1,
      items: item,
    }
    mutate({ kind: 'line', assemblyId: selected.id, id: insert.id, insert, createItem })
    return insert.id
  }

  function createAndAdd() {
    const item = newItemNamed(search)
    if (!item) return
    setFocusId(addItem(item, true) ?? null)
    setSearch('')
  }

  function removeTicked() {
    if (!selected) return
    ticked.forEach((id) => mutate({ kind: 'line', assemblyId: selected.id, id, remove: true }))
    setTicked([])
  }

  const rename = (a: AssemblyRow, patch: Omit<Partial<AssemblyRow>, 'assembly_items'>) => mutate({ kind: 'assembly', id: a.id, patch })

  return (
    <div className="flex flex-col gap-4">
      <CatalogTabs />
      {load.isError && !assemblies && <LoadError what="assemblies" onRetry={() => load.refetch()} />}
      {itemsLoad.isError && !allItems && <LoadError what="items" onRetry={() => itemsLoad.refetch()} />}
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 md:grid-cols-[22rem_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-2">
          <Button onClick={addAssembly} disabled={!assemblies} className="self-start">
            Add assembly
          </Button>
          {allTags.length > 0 && (
            <div role="group" aria-label="Filter by tag" className="flex flex-wrap gap-1.5">
              {allTags.map((t) => {
                const on = tagFilter.includes(t)
                return (
                  <Button key={t} size="sm" variant={on ? 'default' : 'outline'} aria-pressed={on} className="rounded-full max-md:min-h-11!"
                    onClick={() => setTagFilter(on ? tagFilter.filter((x) => x !== t) : [...tagFilter, t])}>
                    {t}
                  </Button>
                )
              })}
            </div>
          )}
          {shown?.length === 0 && assemblies?.length !== 0 && <p className="text-sm text-muted-foreground">No assembly has every chosen tag.</p>}
          {shown?.map((a) => {
            const u = rollup(a.assembly_items)
            return (
              <div
                key={a.id}
                onClick={() => { setSelectedId(a.id); setTicked([]) }}
                aria-current={a.id === selectedId ? 'true' : undefined}
                className="cursor-pointer rounded-md border p-2 aria-[current=true]:bg-muted"
              >
                <Input
                  key={a.name}
                  aria-label="Assembly name"
                  defaultValue={a.name}
                  onBlur={(e) => {
                    const name = e.target.value.trim()
                    if (name && name !== a.name) rename(a, { name })
                    else e.target.value = a.name
                  }}
                />
                <div className="mt-1 flex justify-between text-sm text-muted-foreground">
                  <span>{a.category || 'No category'}</span>
                  <span>
                    {formatUnitCost(u.unitCostCents)} · {formatHours(u.labourHoursPerUnit)} h
                  </span>
                </div>
                {a.tags.length > 0 && <p className="mt-1 text-sm text-muted-foreground">{a.tags.map((t) => `#${t}`).join(' ')}</p>}
              </div>
            )
          })}
        </div>

        <div className="flex min-w-0 flex-col gap-3">
          {!selected ? (
            <p className="text-sm text-muted-foreground">
              {assemblies?.length === 0
                ? 'An assembly is a set of catalogue items that goes onto an estimate as one line, such as a camera with its cable and connectors. Choose “Add assembly” to build your first one.'
                : 'Select or add an assembly.'}
            </p>
          ) : (
            <>
              <Input
                key={selected.category}
                aria-label="Category"
                placeholder="Category"
                className="w-full sm:w-64"
                defaultValue={selected.category}
                onBlur={(e) => {
                  if (e.target.value !== selected.category) rename(selected, { category: e.target.value })
                }}
              />
              <div className="max-w-md text-sm">
                <TagInput key={selected.id} tags={selected.tags} suggestions={allTags} onChange={(tags) => rename(selected, { tags })} />
              </div>
              <label className="flex items-center gap-2 text-sm">
                Device type
                <select
                  className="h-8 rounded-md border bg-background px-2"
                  value={selected.device_type ?? ''}
                  onChange={(e) => rename(selected, { device_type: (e.target.value || null) as AssemblyRow['device_type'] })}
                >
                  <option value="">Not set</option>
                  {DEVICE_TYPES.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </label>
              <p className="text-sm text-muted-foreground">
                A line added from this assembly takes this type; each of its items keeps its own.
              </p>
              <Command className="max-w-md border" filter={searchFilter}>
                <CommandInput placeholder="Add item…" value={search} onValueChange={setSearch} />
                {/* cmdk selects on every click, and a pick re-flows the list under the pointer:
                    the repeat clicks of a double-click must not pick whatever landed there. */}
                <CommandList onClickCapture={(e) => { if (e.detail > 1) e.stopPropagation() }}>
                  <CommandEmpty>Type a name to create a new item.</CommandEmpty>
                  {allItems
                    ?.filter((i) => i.is_active)
                    .map((i) => (
                      <CommandItem key={i.id} value={`${i.name} ${i.part_number} ${i.id}`} onSelect={() => addItem(i)}>
                        {i.name}
                      </CommandItem>
                    ))}
                  {createName && (
                    <CommandItem value={createValue} onSelect={createAndAdd}>
                      Create “{createName}”
                    </CommandItem>
                  )}
                </CommandList>
              </Command>
              <div>
                <Button variant="outline" size="sm" disabled={ticked.length === 0} onClick={removeTicked}>
                  Remove selected
                </Button>
              </div>
              {lines.length === 0 && (
                <p className="text-sm text-muted-foreground">Add items from the catalogue, or type a new name to create one.</p>
              )}
              <DataGrid
                grid={gridRef}
                rows={rows}
                columns={columns}
                onSelectionChange={setTicked}
                onCellEdit={(row, field, value) => {
                  if (field === 'quantity') mutate({ kind: 'line', assemblyId: selected.id, id: row.id, patch: { quantity: value as number } })
                  else mutate({ kind: 'item', id: row.item_id, patch: { [field]: value } })
                }}
              />
              <p className="text-sm text-muted-foreground">
                Unit, unit cost and labor hours belong to the catalogue item: changing them here changes the item everywhere it
                is used from now on. Estimates already written keep their own copies.
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
