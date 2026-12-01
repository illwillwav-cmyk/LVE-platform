'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { ICellRendererParams } from 'ag-grid-community'
import { use, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { DataGrid, type GridColumn } from '@/components/data-grid'
import { CatalogTabs } from '@/components/library/catalog-tabs'
import { LoadError } from '@/components/load-error'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { catalogMakers } from '@/lib/catalog-search'
import { CABLE_KINDS, DEVICE_TYPES, guessCableKind, guessDeviceType } from '@/lib/device-types'
import { itemsToCsv, parseItemsCsv, type ItemUpsert } from '@/lib/items-csv'
import { loadItemColumns, saveItemColumns } from '@/lib/item-columns'
import { itemsQuery, labourClassesQuery, type ItemRow } from '@/lib/library'
import { labourHint, parseLabourHours } from '@/lib/money'
import { optimisticMutationOptions, useOptimisticData } from '@/lib/optimistic'
import { PartlySavedError, updateInChunks } from '@/lib/paging'
import { createClient } from '@/lib/supabase/client'
import { suppliersQuery, vendorGoneMessage } from '@/lib/suppliers'
import { ItemPanel } from './item-panel'
import { PerFootDialog } from './per-foot-dialog'

// One edit = one update over `ids` (a single cell or a bulk edit), or one new row.
type Edit = { ids: string[]; patch: Partial<ItemRow>; insert?: ItemRow }

const labels: Partial<Record<keyof ItemRow, string>> = {
  name: 'Name',
  category: 'Category',
  manufacturer: 'Manufacturer',
  part_number: 'Part number',
  supplier_id: 'Vendor',
  unit: 'Unit',
  measure: 'Measure',
  device_type: 'Device type',
  cable_kind: 'Cable kind',
  device_type_confirmed: 'Confirmed',
  unit_cost_cents: 'Unit cost',
  labour_hours_per_unit: 'Labor/unit',
  labour_class_id: 'Labour class',
  is_active: 'Active',
  ports: 'Ports',
  poe_watts: 'PoE watts',
  poe_draw_w: 'PoE draw (W)',
  channels: 'Channels',
  outputs: 'Outputs',
  amps: 'Amps',
  doors: 'Doors',
  includes_storage: 'Includes storage',
  self_powered: 'Self-powered',
}
const bulkFields = [
  'category', 'manufacturer', 'supplier_id', 'unit', 'device_type', 'cable_kind', 'labour_class_id', 'labour_hours_per_unit', 'is_active',
] as const
type BulkField = (typeof bulkFields)[number]

const filters = {
  missingCost: { label: 'Missing cost', test: (r: ItemRow) => r.unit_cost_cents === 0 },
  missingHours: { label: 'Missing labour hours', test: (r: ItemRow) => r.labour_hours_per_unit === 0 },
  inactive: { label: 'Inactive', test: (r: ItemRow) => !r.is_active },
  unconfirmed: { label: 'Unconfirmed', test: (r: ItemRow) => !r.device_type_confirmed },
}
type Filter = keyof typeof filters

const deviceNames: Record<string, string> = Object.fromEntries(DEVICE_TYPES.map((t) => [t.id, t.label]))
const cableNames: Record<string, string> = Object.fromEntries([['', ''], ...CABLE_KINDS.map((k) => [k.id, k.label])])
const nullable = new Set(['labour_class_id', 'cable_kind', 'supplier_id'])
const NO_VENDOR = 'none' // the Vendor filter's "No vendor"; a real vendor is a uuid

// An unconfirmed item with no type yet shows the guess from its name, in grey, until the office confirms it.
const typeCell = (names: Record<string, string>, guess: (r: ItemRow) => string | null) =>
  function TypeCell({ value, data }: ICellRendererParams<ItemRow>) {
    if (value != null || !data || data.device_type_confirmed) return names[value ?? '']
    const g = guess(data)
    return g && <span className="text-muted-foreground">{names[g]}</span>
  }
const capacity = (field: keyof ItemRow, scale: number): GridColumn<ItemRow> =>
  ({ field, headerName: labels[field], kind: 'number', nullable: true, scale, width: 120 })
const checkbox = (field: keyof ItemRow): GridColumn<ItemRow> =>
  ({ field, headerName: labels[field], width: 140, cellRenderer: 'agCheckboxCellRenderer', cellEditor: 'agCheckboxCellEditor' })

const apply = (rows: ItemRow[], e: Edit) =>
  e.insert && !rows.some((r) => r.id === e.insert!.id)
    ? [...rows, e.insert]
    : rows.map((r) => (e.ids.includes(r.id) ? { ...r, ...e.patch } : r))

export default function ItemsPage({ searchParams }: { searchParams: Promise<{ filter?: string }> }) {
  // ?filter=missingCost opens with that filter on (linked from the Jobber item import result).
  const { filter } = use(searchParams)
  const queryClient = useQueryClient()
  // Every item, filtered in the browser (see the shortcut note in lib/paging.ts).
  const itemsLoad = useQuery(itemsQuery)
  const { data: classes, ...classesLoad } = useQuery(labourClassesQuery)
  const { data: vendors, ...vendorsLoad } = useQuery(suppliersQuery)
  // null = "New item"; undefined = closed.
  const [panelItem, setPanelItem] = useState<ItemRow | null | undefined>(undefined)
  const items = useOptimisticData<ItemRow[], Edit>(['items'], ['items-edit'], apply)
  const options = optimisticMutationOptions<ItemRow[], Edit>({
    queryClient,
    queryKey: ['items'],
    mutationKey: ['items-edit'],
    apply,
    mutationFn: async ({ ids, patch, insert }) => {
      const table = createClient().from('items')
      if (insert) {
        const { data, error } = await table.insert(insert).select('id')
        if (error) throw error
        if (!data.length) throw new Error('Not saved')
        return
      }
      // A bulk edit can cover hundreds of rows: sent in chunks, so the URL stays short enough.
      await updateInChunks(ids, (chunk) => table.update(patch).in('id', chunk).select('id'))
    },
    errorMessage: ({ ids, patch, insert }, error) => {
      if (insert) return 'Could not add item'
      const gone = vendorGoneMessage(error instanceof PartlySavedError ? error.cause : error)
      if (gone) return gone
      const what = `Could not save ${labels[Object.keys(patch)[0] as keyof ItemRow]}`
      const saved = error instanceof PartlySavedError ? error.saved : 0
      if (ids.length === 1) return what
      return saved ? `${what} on every row: ${saved} of ${ids.length} were updated` : `${what}. Nothing was changed`
    },
  })
  const { mutate } = useMutation({
    ...options,
    onError: (error, ...rest) => {
      options.onError?.(error, ...rest)
      // Part of a bulk edit was saved: show what the database now holds.
      if (error instanceof PartlySavedError && error.saved) queryClient.invalidateQueries({ queryKey: ['items'] })
      // The picked vendor may have been deleted meanwhile: reload the list so it is not offered again.
      if ('supplier_id' in rest[0].patch) queryClient.invalidateQueries({ queryKey: ['suppliers'] })
    },
  })

  const columns = useMemo<GridColumn<ItemRow>[]>(() => {
    const classNames = Object.fromEntries([['', ''], ...(classes ?? []).map((c) => [c.id, c.name])])
    const vendorNames = Object.fromEntries([['', ''], ...(vendors ?? []).map((v) => [v.id, v.name])])
    return [
      { field: 'name', headerName: labels.name, pinOnPhone: true },
      {
        colId: 'edit',
        headerName: '',
        width: 80,
        editable: false,
        cellRenderer: ({ data }: ICellRendererParams<ItemRow>) => (
          <Button size="sm" variant="ghost" tabIndex={-1} onClick={() => setPanelItem(data)}>
            Edit
          </Button>
        ),
        // The grid keeps the keyboard, so Enter on this cell opens the panel, as the button does.
        suppressKeyboardEvent: ({ event, data }) => {
          if (event.key !== 'Enter' || !data) return false
          if (event.type === 'keydown') setPanelItem(data)
          return true
        },
      },
      { field: 'category', headerName: labels.category },
      { field: 'manufacturer', headerName: labels.manufacturer },
      { field: 'part_number', headerName: labels.part_number },
      {
        field: 'supplier_id',
        headerName: labels.supplier_id,
        cellEditor: 'agSelectCellEditor',
        cellEditorParams: { values: Object.keys(vendorNames) },
        refData: vendorNames,
      },
      { field: 'unit', headerName: labels.unit, width: 90 },
      {
        field: 'measure',
        headerName: labels.measure,
        width: 110,
        cellEditor: 'agSelectCellEditor',
        cellEditorParams: { values: ['count', 'length'] },
      },
      {
        field: 'device_type',
        headerName: labels.device_type,
        cellEditor: 'agSelectCellEditor',
        cellEditorParams: { values: DEVICE_TYPES.map((t) => t.id) },
        refData: deviceNames,
        cellRenderer: typeCell(deviceNames, guessDeviceType),
      },
      {
        field: 'cable_kind',
        headerName: labels.cable_kind,
        cellEditor: 'agSelectCellEditor',
        cellEditorParams: { values: Object.keys(cableNames) },
        refData: cableNames,
        cellRenderer: typeCell(cableNames, guessCableKind),
      },
      { ...checkbox('device_type_confirmed'), width: 120, editable: false },
      { field: 'unit_cost_cents', headerName: labels.unit_cost_cents, kind: 'unitCost', scale: 4 },
      { field: 'labour_hours_per_unit', headerName: labels.labour_hours_per_unit, kind: 'labour', scale: 4 },
      {
        field: 'labour_class_id',
        headerName: labels.labour_class_id,
        cellEditor: 'agSelectCellEditor',
        cellEditorParams: { values: Object.keys(classNames) },
        refData: classNames,
      },
      {
        field: 'is_active',
        headerName: labels.is_active,
        width: 90,
        cellRenderer: 'agCheckboxCellRenderer',
        cellEditor: 'agCheckboxCellEditor',
      },
      capacity('ports', 0),
      capacity('poe_watts', 2),
      capacity('poe_draw_w', 2),
      capacity('channels', 0),
      capacity('outputs', 0),
      capacity('amps', 3),
      capacity('doors', 0),
      checkbox('includes_storage'),
      checkbox('self_powered'),
    ]
  }, [classes, vendors])

  const [search, setSearch] = useState('')
  const [active, setActive] = useState<Filter[]>(() => (filter && Object.hasOwn(filters, filter) ? [filter as Filter] : []))
  const [vendorFilter, setVendorFilter] = useState('') // '' = all, NO_VENDOR, or a vendor id
  const [makerFilter, setMakerFilter] = useState('') // '' = all, else a lowercased manufacturer
  const makers = useMemo(() => catalogMakers(items ?? []), [items])

  // Name and Edit always show; the rest as picked in the Columns menu, remembered in this browser.
  // Confirm shown saves the type and cable kind, so the Unconfirmed filter always shows both.
  const [visible, setVisible] = useState(loadItemColumns)
  const toggleable = columns.filter((c) => c.field && c.field !== 'name')
  const unconfirmedOn = active.includes('unconfirmed')
  const shownColumns = useMemo(
    () => columns.map((c) => (!c.field || c.field === 'name' ? c : {
      ...c, hide: !visible.includes(c.field) && !(unconfirmedOn && (c.field === 'device_type' || c.field === 'cable_kind')),
    })),
    [columns, visible, unconfirmedOn],
  )
  function toggleColumn(field: string) {
    const next = visible.includes(field) ? visible.filter((f) => f !== field) : [...visible, field]
    setVisible(next)
    saveItemColumns(next)
  }
  const shown = useMemo(() => {
    const q = search.trim().toLowerCase()
    return (items ?? []).filter(
      (r) =>
        active.every((f) => filters[f].test(r)) &&
        (!vendorFilter || (r.supplier_id ?? NO_VENDOR) === vendorFilter) &&
        (!makerFilter || r.manufacturer.trim().toLowerCase() === makerFilter) &&
        [r.name, r.part_number, r.manufacturer].some((t) => t.toLowerCase().includes(q)),
    )
  }, [items, search, active, vendorFilter, makerFilter])

  // Saves each shown row's type and cable kind, the grey guess where none is set, as confirmed.
  // Rows with the same values go as one update (in chunks), so a long list is a few requests.
  function confirmShown() {
    const groups = new Map<string, Edit>()
    for (const r of shown) {
      const patch = { device_type: r.device_type ?? guessDeviceType(r), cable_kind: r.cable_kind ?? guessCableKind(r), device_type_confirmed: true }
      const key = `${patch.device_type} ${patch.cable_kind}`
      const group = groups.get(key)
      if (group) group.ids.push(r.id)
      else groups.set(key, { ids: [r.id], patch })
    }
    groups.forEach((e) => mutate(e))
  }

  const fileRef = useRef<HTMLInputElement>(null)
  const [pending, setPending] = useState<{ rows: ItemUpsert[]; added: number; errors: { row: number; message: string }[] } | null>(null)

  function exportCsv() {
    const url = URL.createObjectURL(new Blob(['\ufeff' + itemsToCsv(items ?? [], classes ?? [])], { type: 'text/csv' }))
    const a = Object.assign(document.createElement('a'), { href: url, download: 'items.csv' })
    a.click()
    URL.revokeObjectURL(url)
  }

  async function pickFile(file: File | undefined) {
    if (!file || !items || !classes) return
    const { rows, errors } = parseItemsCsv(await file.text(), classes, items)
    const known = new Set(items.map((i) => i.id))
    setPending({ rows, errors, added: rows.filter((r) => !known.has(r.id)).length })
  }

  // One upsert is one SQL statement, so Postgres applies every row or none.
  const importMutation = useMutation({
    mutationFn: async (rows: ItemUpsert[]) => {
      const { error } = await createClient().from('items').upsert(rows, { onConflict: 'id' })
      if (error) throw error
    },
    onSuccess: () => {
      setPending(null)
      toast.success('Import complete')
    },
    onError: () => toast.error('Import failed, nothing was changed'),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['items'] }),
  })

  const [selected, setSelected] = useState<string[]>([])
  // Switch to per foot works on the selected rows, or on every row shown when none is selected. null = closed.
  const [perFoot, setPerFoot] = useState<ItemRow[] | null>(null)
  const [bulkField, setBulkField] = useState<BulkField>('category')
  const [bulkValue, setBulkValue] = useState('')

  function applyBulk() {
    let value: unknown = bulkValue
    if (bulkField === 'labour_class_id' || bulkField === 'cable_kind' || bulkField === 'supplier_id') value = bulkValue || null
    if (bulkField === 'is_active') value = bulkValue === 'true'
    if (bulkField === 'labour_hours_per_unit') {
      const hours = parseLabourHours(bulkValue) // kept to 4 decimals, numeric(10,4), so the screen matches what is saved
      if (hours === null) return void toast.error(`Labor/unit must be 0 or more, in hours like 1.5 or minutes like 15m, not “${bulkValue.trim()}”`)
      value = hours
    }
    // Picking a type is the office confirming it.
    mutate({ ids: selected, patch: bulkField === 'device_type' ? { device_type: value as ItemRow['device_type'], device_type_confirmed: true } : { [bulkField]: value } })
  }

  return (
    <div className="flex flex-col gap-3">
      <CatalogTabs />
      <div className="flex flex-wrap items-center gap-2">
        <Input
          aria-label="Search items"
          placeholder="Search name, part number, manufacturer"
          className="w-full sm:w-72"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <select aria-label="Vendor" className="h-8 max-w-full rounded-md border bg-background px-2 text-sm" value={vendorFilter} onChange={(e) => setVendorFilter(e.target.value)}>
          <option value="">All vendors</option>
          <option value={NO_VENDOR}>No vendor</option>
          {vendors?.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
        </select>
        <select aria-label="Manufacturer" className="h-8 max-w-full rounded-md border bg-background px-2 text-sm" value={makerFilter} onChange={(e) => setMakerFilter(e.target.value)}>
          <option value="">All manufacturers</option>
          {makers.map(([key, name]) => <option key={key} value={key}>{name}</option>)}
        </select>
        {(Object.keys(filters) as Filter[]).map((f) => (
          <Button
            key={f}
            size="sm"
            variant={active.includes(f) ? 'default' : 'outline'}
            aria-pressed={active.includes(f)}
            onClick={() => setActive((a) => (a.includes(f) ? a.filter((x) => x !== f) : [...a, f]))}
          >
            {filters[f].label}
          </Button>
        ))}
        {active.includes('unconfirmed') && (
          <Button size="sm" onClick={confirmShown} disabled={!shown.length}>
            Confirm shown
          </Button>
        )}
        <Button size="sm" variant="outline" disabled={!shown.length}
          onClick={() => setPerFoot(selected.length ? (items ?? []).filter((r) => selected.includes(r.id)) : shown)}>
          Switch to per foot
        </Button>
        <input ref={fileRef} type="file" accept=".csv,text/csv" hidden aria-label="Import CSV file"
          onChange={(e) => { pickFile(e.target.files?.[0]); e.target.value = '' }} />
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="outline" className="ml-auto" />}>Columns</DropdownMenuTrigger>
          <DropdownMenuContent className="max-h-80">
            {toggleable.map((c) => (
              <DropdownMenuCheckboxItem key={c.field} checked={visible.includes(c.field!)} onCheckedChange={() => toggleColumn(c.field!)}>
                {c.headerName}
              </DropdownMenuCheckboxItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        <Button variant="outline" onClick={exportCsv} disabled={!items || !classes}>
          Export
        </Button>
        <Button variant="outline" onClick={() => fileRef.current?.click()} disabled={!items || !classes}>
          Import
        </Button>
        <Button onClick={() => setPanelItem(null)} disabled={!items || !classes}>
          New item
        </Button>
      </div>

      {/* The bar always takes its space, so ticking the first row does not shift the grid under the pointer. */}
      <div className="min-h-12">
        {selected.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 rounded-md border bg-muted px-3 py-2 text-sm">
            <span>{selected.length} selected. Set field…</span>
            <select
              aria-label="Field to set"
              className="h-8 rounded-md border bg-background px-2"
              value={bulkField}
              onChange={(e) => {
                setBulkField(e.target.value as BulkField)
                setBulkValue(e.target.value === 'is_active' ? 'true' : e.target.value === 'device_type' ? DEVICE_TYPES[0].id : '')
              }}
            >
              {bulkFields.map((f) => (
                <option key={f} value={f}>
                  {labels[f]}
                </option>
              ))}
            </select>
            {bulkField === 'labour_class_id' || bulkField === 'is_active' || bulkField === 'device_type' || bulkField === 'cable_kind' || bulkField === 'supplier_id' ? (
              <select
                aria-label="Value"
                className="h-8 rounded-md border bg-background px-2"
                value={bulkValue}
                onChange={(e) => setBulkValue(e.target.value)}
              >
                {bulkField === 'is_active' ? (
                  <>
                    <option value="true">Active</option>
                    <option value="false">Inactive</option>
                  </>
                ) : bulkField === 'device_type' || bulkField === 'cable_kind' ? (
                  (bulkField === 'device_type' ? DEVICE_TYPES : [{ id: '', label: 'None' }, ...CABLE_KINDS]).map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.label}
                    </option>
                  ))
                ) : bulkField === 'supplier_id' ? (
                  <>
                    <option value="">No vendor</option>
                    {vendors?.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name}
                      </option>
                    ))}
                  </>
                ) : (
                  <>
                    <option value="">None</option>
                    {classes?.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </>
                )}
              </select>
            ) : (
              <Input
                aria-label="Value"
                className="w-48 max-w-full"
                placeholder={bulkField === 'labour_hours_per_unit' ? labourHint : undefined}
                value={bulkValue}
                onChange={(e) => setBulkValue(e.target.value)}
              />
            )}
            <Button size="sm" onClick={applyBulk}>
              Apply
            </Button>
          </div>
        )}
      </div>

      {active.includes('unconfirmed') && (
        <p className="text-sm text-muted-foreground">
          Grey types are guesses from the item name. Fix any that are wrong, then Confirm shown saves the rest as they appear.
        </p>
      )}
      {((itemsLoad.isError && !items) || (classesLoad.isError && !classes) || (vendorsLoad.isError && !vendors)) && (
        <LoadError
          what="items"
          onRetry={() => {
            itemsLoad.refetch()
            classesLoad.refetch()
            vendorsLoad.refetch()
          }}
        />
      )}
      {/* Wait for the classes and vendors: AG Grid does not redraw cells when a column's refData changes. */}
      {items && classes && vendors && (
        <DataGrid
          rows={shown}
          columns={shownColumns}
          onSelectionChange={setSelected}
          onCellEdit={(row, field, value) =>
            mutate({
              ids: [row.id],
              // Picking a type is the office confirming it.
              patch: field === 'device_type' ? { device_type: value as ItemRow['device_type'], device_type_confirmed: true }
                : { [field]: nullable.has(field) ? value || null : value },
            })
          }
        />
      )}
      <PerFootDialog items={perFoot} onClose={() => setPerFoot(null)} onApply={(edits) => edits.forEach((e) => mutate({ ids: [e.id], patch: e.patch }))} />
      <ItemPanel item={panelItem ?? null} open={panelItem !== undefined} onClose={() => setPanelItem(undefined)} />
      <Dialog open={!!pending} onOpenChange={(o) => !o && !importMutation.isPending && setPending(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{pending?.errors.length ? 'Nothing was imported' : 'Import items'}</DialogTitle>
            <DialogDescription>
              {pending?.errors.length
                ? 'Fix these rows in the file and import it again.'
                : `Add ${pending?.added} new, update ${(pending?.rows.length ?? 0) - (pending?.added ?? 0)} existing?`}
            </DialogDescription>
          </DialogHeader>
          {!!pending?.errors.length && (
            <ul className="max-h-64 overflow-auto text-sm">
              {pending.errors.map((e, i) => (
                <li key={i}>Row {e.row}: {e.message}</li>
              ))}
            </ul>
          )}
          <DialogFooter>
            <Button variant="outline" disabled={importMutation.isPending} onClick={() => setPending(null)}>
              {pending?.errors.length ? 'Close' : 'Cancel'}
            </Button>
            {!pending?.errors.length && (
              <Button disabled={importMutation.isPending || !pending?.rows.length} onClick={() => importMutation.mutate(pending!.rows)}>
                Import
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
