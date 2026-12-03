'use client'

// Crew-safe Warehouse, Tech Van, and Field/Site Inventory board.
// Zero cost, price, or money imports — safe on Office (/inventory), Supervisor (/field/inventory), and Tech (/my/inventory).
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, ArrowLeftRight, Boxes, Plus } from 'lucide-react'
import { useMemo, useState } from 'react'
import { toast } from 'sonner'
import { LoadError } from '@/components/load-error'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  consumeJobsKey, createInventoryLocation, crewCatalogKey, fetchConsumeJobs, fetchCrewCatalogItems, fetchInventoryLocations,
  fetchInventoryStock, fetchInventoryTransactions, inventoryLocationsKey, inventoryStockKey,
  inventoryTxKey, LOCATION_TYPE_LABELS, recordInventoryTransaction,
  type InventoryTxType, type LocationType,
} from '@/lib/inventory'
import { jobLabel, profilesQuery } from '@/lib/job-common'
import { createClient } from '@/lib/supabase/client'

type Tab = LocationType | 'activity'

export function InventoryBoard({ canManage }: { canManage: boolean }) {
  const queryClient = useQueryClient()
  const [tab, setTab] = useState<Tab>('warehouse')
  const [search, setSearch] = useState('')
  const [showAddLoc, setShowAddLoc] = useState(false)
  const [locName, setLocName] = useState('')
  const [locType, setLocType] = useState<LocationType>('tech_van')
  const [locProfileId, setLocProfileId] = useState('')

  const [showTx, setShowTx] = useState(false)
  const [txType, setTxType] = useState<InventoryTxType>(canManage ? 'receive' : 'transfer')
  const [itemSearch, setItemSearch] = useState('')
  const [itemId, setItemId] = useState('')
  const [fromLocId, setFromLocId] = useState('')
  const [toLocId, setToLocId] = useState('')
  const [qty, setQty] = useState('1')
  const [bin, setBin] = useState('')
  const [minQty, setMinQty] = useState('')
  const [note, setNote] = useState('')
  const [jobId, setJobId] = useState('')

  const consumeJobs = useQuery({
    queryKey: consumeJobsKey,
    queryFn: () => fetchConsumeJobs(createClient()),
    enabled: showTx && txType === 'consume',
  })
  // The job they're checked in on is picked first, until they choose another.
  const useJobId = jobId || consumeJobs.data?.checkedInJobId || ''
  const locationsLoad = useQuery({
    queryKey: inventoryLocationsKey,
    queryFn: () => fetchInventoryLocations(createClient()),
    staleTime: 60_000,
  })
  const stockLoad = useQuery({
    queryKey: inventoryStockKey,
    queryFn: () => fetchInventoryStock(createClient()),
    refetchInterval: 30_000,
  })
  const txLoad = useQuery({
    queryKey: inventoryTxKey,
    queryFn: () => fetchInventoryTransactions(createClient(), 60),
    enabled: tab === 'activity',
  })
  const catalogLoad = useQuery({
    queryKey: crewCatalogKey,
    queryFn: () => fetchCrewCatalogItems(createClient()),
    staleTime: 5 * 60_000,
  })
  const { data: profiles } = useQuery({ ...profilesQuery, enabled: canManage })

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: inventoryLocationsKey })
    queryClient.invalidateQueries({ queryKey: inventoryStockKey })
    queryClient.invalidateQueries({ queryKey: inventoryTxKey })
  }

  const addLocation = useMutation({
    mutationFn: () => {
      if (!locName.trim()) throw new Error('Enter a location name')
      return createInventoryLocation(createClient(), {
        name: locName,
        location_type: locType,
        profile_id: locType === 'tech_van' && locProfileId ? locProfileId : null,
      })
    },
    onSuccess: () => {
      invalidate()
      setLocName('')
      setLocProfileId('')
      setShowAddLoc(false)
      toast.success('Inventory location added')
    },
    onError: (e: Error) => toast.error(e.message || 'Couldn’t add location'),
  })

  const runTx = useMutation({
    mutationFn: () => {
      if (!itemId) throw new Error('Select a catalog item')
      const n = Number(qty)
      if (!Number.isFinite(n) || n <= 0) throw new Error('Enter a quantity greater than 0')
      if (txType === 'receive' && !toLocId) throw new Error('Choose a destination location')
      if (txType === 'adjust' && !toLocId) throw new Error('Choose a location to adjust')
      if (txType === 'consume' && !fromLocId) throw new Error('Choose a source location')
      if (txType === 'consume' && !useJobId) throw new Error('Choose the job it was used on')
      if ((txType === 'transfer' || txType === 'return') && (!fromLocId || !toLocId || fromLocId === toLocId)) {
        throw new Error('Choose different source and destination locations')
      }
      return recordInventoryTransaction(createClient(), {
        type: txType,
        itemId,
        quantity: n,
        fromLocationId: fromLocId || null,
        toLocationId: toLocId || null,
        jobId: txType === 'consume' ? useJobId : null,
        binLocation: bin || undefined,
        minQuantity: minQty !== '' ? Math.max(0, Number(minQty) || 0) : undefined,
        note,
      })
    },
    onSuccess: () => {
      invalidate()
      setQty('1')
      setBin('')
      setMinQty('')
      setNote('')
      setShowTx(false)
      toast.success('Inventory updated')
    },
    onError: (e: Error) => toast.error(e.message || 'Couldn’t update inventory'),
  })

  const locations = useMemo(() => locationsLoad.data ?? [], [locationsLoad.data])
  const stock = useMemo(() => stockLoad.data ?? [], [stockLoad.data])
  const catalog = useMemo(() => catalogLoad.data ?? [], [catalogLoad.data])
  const itemMap = useMemo(() => new Map(catalog.map((c) => [c.id, c])), [catalog])
  const locMap = useMemo(() => new Map(locations.map((l) => [l.id, l])), [locations])

  const filteredLocations = useMemo(
    () => (tab === 'activity' ? [] : locations.filter((l) => l.location_type === tab)),
    [locations, tab],
  )

  const itemMatches = useMemo(() => {
    const q = itemSearch.trim().toLowerCase()
    if (!q) return catalog.slice(0, 12)
    return catalog.filter((c) => `${c.name} ${c.manufacturer} ${c.part_number}`.toLowerCase().includes(q)).slice(0, 12)
  }, [catalog, itemSearch])

  const lowStockCount = useMemo(
    () => stock.filter((s) => Number(s.min_quantity) > 0 && Number(s.quantity) <= Number(s.min_quantity)).length,
    [stock],
  )

  return (
    <div className="flex flex-col gap-4">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-semibold">
            <Boxes className="h-5 w-5 text-primary" />
            Inventory
            {lowStockCount > 0 && (
              <Badge variant="outline" className="border-amber-300 bg-amber-50 text-amber-900">
                <AlertTriangle className="mr-1 h-3 w-3" />
                {lowStockCount} low stock
              </Badge>
            )}
          </h1>
          <p className="text-sm text-muted-foreground">
            Track Warehouse, Tech Van, and Field/Site stock — receive deliveries, transfer to vans/sites, and log job usage.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button className="h-11" onClick={() => setShowTx((s) => !s)}>
            <ArrowLeftRight className="mr-1.5 h-4 w-4" />
            Move / Update Stock
          </Button>
          {canManage && (
            <Button variant="outline" className="h-11" onClick={() => setShowAddLoc((s) => !s)}>
              <Plus className="mr-1.5 h-4 w-4" />
              Add Van / Site
            </Button>
          )}
        </div>
      </header>

      {showAddLoc && canManage && (
        <form
          className="flex flex-col gap-3 rounded-lg border bg-muted/20 p-4"
          onSubmit={(e) => {
            e.preventDefault()
            addLocation.mutate()
          }}
        >
          <div className="text-sm font-semibold">Add Inventory Location</div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <Input
              className="h-11 bg-background"
              placeholder="Name (e.g. Van 2 — Scott, Shamrock Site)"
              value={locName}
              onChange={(e) => setLocName(e.target.value)}
            />
            <select
              className="h-11 rounded-md border bg-background px-3 text-sm"
              value={locType}
              onChange={(e) => setLocType(e.target.value as LocationType)}
            >
              <option value="warehouse">Warehouse</option>
              <option value="tech_van">Tech Van</option>
              <option value="site">Field / Site</option>
            </select>
            {locType === 'tech_van' && (
              <select
                className="h-11 rounded-md border bg-background px-3 text-sm"
                value={locProfileId}
                onChange={(e) => setLocProfileId(e.target.value)}
              >
                <option value="">Assign to Tech (optional)</option>
                {(profiles ?? []).map((p) => (
                  <option key={p.id} value={p.id}>{p.full_name || 'Unnamed'} ({p.role})</option>
                ))}
              </select>
            )}
          </div>
          <div className="flex gap-2">
            <Button type="submit" disabled={addLocation.isPending}>Save Location</Button>
            <Button type="button" variant="outline" onClick={() => setShowAddLoc(false)}>Cancel</Button>
          </div>
        </form>
      )}

      {showTx && (
        <form
          className="flex flex-col gap-3 rounded-lg border bg-muted/20 p-4"
          onSubmit={(e) => {
            e.preventDefault()
            runTx.mutate()
          }}
        >
          <div className="flex flex-wrap gap-1.5">
            {(canManage
              ? (['receive', 'transfer', 'consume', 'return', 'adjust'] as const)
              : (['transfer', 'consume', 'return'] as const)
            ).map((t) => (
              <Button
                key={t}
                type="button"
                size="sm"
                variant={txType === t ? 'default' : 'outline'}
                className="capitalize"
                onClick={() => setTxType(t)}
              >
                {t === 'consume' ? 'Use on Job' : t}
              </Button>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div className="flex flex-col gap-1">
              <Label>Item</Label>
              <Input
                className="h-10 bg-background"
                placeholder="Search item by name or part #…"
                value={itemSearch}
                onChange={(e) => setItemSearch(e.target.value)}
              />
              <select
                className="h-10 rounded-md border bg-background px-2 text-sm"
                value={itemId}
                onChange={(e) => setItemId(e.target.value)}
              >
                <option value="">Choose item…</option>
                {itemMatches.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.name}{i.part_number ? ` (${i.part_number})` : ''} [{i.unit}]
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="flex flex-col gap-1">
                <Label>{txType === 'adjust' ? 'New Qty' : 'Quantity'}</Label>
                <Input
                  type="number"
                  step="any"
                  min="0.01"
                  className="h-10 bg-background"
                  value={qty}
                  onChange={(e) => setQty(e.target.value)}
                />
              </div>
              <div className="flex flex-col gap-1">
                <Label>Bin / Shelf (optional)</Label>
                <Input
                  className="h-10 bg-background"
                  placeholder="Aisle 2 / Shelf B"
                  value={bin}
                  onChange={(e) => setBin(e.target.value)}
                />
              </div>
              {(txType === 'receive' || txType === 'adjust') && (
                <div className="flex flex-col gap-1">
                  <Label>Min Stock Alert</Label>
                  <Input
                    type="number"
                    step="any"
                    min="0"
                    className="h-10 bg-background"
                    placeholder="e.g. 5"
                    value={minQty}
                    onChange={(e) => setMinQty(e.target.value)}
                  />
                </div>
              )}
              <div className="flex flex-col gap-1">
                <Label>Note</Label>
                <Input
                  className="h-10 bg-background"
                  placeholder="PO #, Job #, reason…"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {txType === 'consume' && (
              <div className="flex flex-col gap-1">
                <Label>Job</Label>
                <select
                  aria-label="Job"
                  className="h-11 rounded-md border bg-background px-2 text-base"
                  value={useJobId}
                  onChange={(e) => setJobId(e.target.value)}
                >
                  <option value="">Choose job…</option>
                  {(consumeJobs.data?.jobs ?? []).map((j) => (
                    <option key={j.id} value={j.id}>
                      {jobLabel(j.job_number, j.phase_no)} {j.title}
                    </option>
                  ))}
                </select>
              </div>
            )}
            {(txType === 'transfer' || txType === 'consume' || txType === 'return') && (
              <div className="flex flex-col gap-1">
                <Label>From Location</Label>
                <select
                  className="h-10 rounded-md border bg-background px-2 text-sm"
                  value={fromLocId}
                  onChange={(e) => setFromLocId(e.target.value)}
                >
                  <option value="">Choose source…</option>
                  {locations.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name} ({LOCATION_TYPE_LABELS[l.location_type as LocationType] ?? l.location_type})
                    </option>
                  ))}
                </select>
              </div>
            )}
            {(txType === 'receive' || txType === 'transfer' || txType === 'return' || txType === 'adjust') && (
              <div className="flex flex-col gap-1">
                <Label>To Location</Label>
                <select
                  className="h-10 rounded-md border bg-background px-2 text-sm"
                  value={toLocId}
                  onChange={(e) => setToLocId(e.target.value)}
                >
                  <option value="">Choose destination…</option>
                  {locations.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name} ({LOCATION_TYPE_LABELS[l.location_type as LocationType] ?? l.location_type})
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div className="flex gap-2">
            <Button type="submit" disabled={runTx.isPending}>
              {runTx.isPending ? 'Saving…' : 'Record Transaction'}
            </Button>
            <Button type="button" variant="outline" onClick={() => setShowTx(false)}>Cancel</Button>
          </div>
        </form>
      )}

      {/* Tabs + Search */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        {/* Phones: two even rows of finger-sized tabs and a full-width filter. */}
        <div className="grid w-full grid-cols-2 gap-1.5 sm:flex sm:w-auto sm:flex-wrap">
          {([
            ['warehouse', 'Warehouse'],
            ['tech_van', 'Tech Vans'],
            ['site', 'Field / Site'],
            ['activity', 'Activity Log'],
          ] as const).map(([id, label]) => (
            <Button
              key={id}
              size="sm"
              variant={tab === id ? 'default' : 'outline'}
              className="max-sm:h-11 max-sm:text-base"
              onClick={() => setTab(id)}
            >
              {label}
            </Button>
          ))}
        </div>
        {tab !== 'activity' && (
          <Input
            className="h-9 w-full max-sm:h-11 max-sm:text-base sm:w-64"
            placeholder="Filter parts or bins…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        )}
      </div>

      {locationsLoad.isError || stockLoad.isError ? (
        // A failed refresh over the copy kept on the phone (lib/offline-cache.ts) still shows that copy, and says so.
        <LoadError phone={!canManage} saved={Boolean(locationsLoad.data && stockLoad.data)} what="inventory"
          onRetry={() => { locationsLoad.refetch(); stockLoad.refetch() }} />
      ) : null}
      {(locationsLoad.isError || stockLoad.isError) && !(locationsLoad.data && stockLoad.data) ? null : tab === 'activity' ? (<>
        {/* Phones: one card per move; the table from sm up. */}
        <ul className="flex flex-col divide-y rounded-md border sm:hidden">
          {(txLoad.data ?? []).map((tx) => {
            const from = tx.from_location_id ? locMap.get(tx.from_location_id)?.name : null
            const to = tx.to_location_id ? locMap.get(tx.to_location_id)?.name : null
            return (
              <li key={tx.id} className="flex flex-col gap-0.5 p-3">
                <div className="flex items-start justify-between gap-3">
                  <span className="min-w-0 font-medium break-words">
                    <Badge variant="outline" className="mr-2 capitalize">{tx.transaction_type}</Badge>
                    {itemMap.get(tx.item_id)?.name ?? 'Item'}
                  </span>
                  <span className="shrink-0 font-semibold tabular-nums">{Number(tx.quantity)}</span>
                </div>
                <span className="text-sm break-words text-muted-foreground">
                  {[new Date(tx.created_at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }),
                    [from, to].filter(Boolean).join(' → '), tx.performed_by_name, tx.note].filter(Boolean).join(' · ')}
                </span>
              </li>
            )
          })}
        </ul>
        <div className="hidden overflow-x-auto rounded-md border sm:block">
          <table className="w-full text-sm [&_td]:px-3 [&_th]:px-3">
            <thead>
              <tr className="border-b bg-muted/40 text-left text-xs text-muted-foreground">
                <th className="py-2">When</th>
                <th>Action</th>
                <th>Item</th>
                <th className="text-right">Qty</th>
                <th>From → To</th>
                <th>By</th>
                <th>Note</th>
              </tr>
            </thead>
            <tbody>
              {(txLoad.data ?? []).map((tx) => {
                const it = itemMap.get(tx.item_id)
                const from = tx.from_location_id ? locMap.get(tx.from_location_id)?.name : null
                const to = tx.to_location_id ? locMap.get(tx.to_location_id)?.name : null
                return (
                  <tr key={tx.id} className="border-b last:border-b-0">
                    <td className="py-2 text-xs whitespace-nowrap text-muted-foreground">
                      {new Date(tx.created_at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
                    </td>
                    <td><Badge variant="outline" className="capitalize">{tx.transaction_type}</Badge></td>
                    <td className="font-medium">{it?.name ?? 'Item'}</td>
                    <td className="text-right tabular-nums">{Number(tx.quantity)}</td>
                    <td className="text-xs text-muted-foreground">{[from, to].filter(Boolean).join(' → ') || '—'}</td>
                    <td className="text-xs">{tx.performed_by_name || '—'}</td>
                    <td className="text-xs text-muted-foreground">{tx.note || '—'}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </>) : filteredLocations.length === 0 ? (
        <p className="rounded-md border p-6 text-sm text-muted-foreground">
          No {LOCATION_TYPE_LABELS[tab]} locations yet.
          {canManage && <> Click <strong>Add Van / Site</strong> to create one.</>}
        </p>
      ) : (
        <div className="flex flex-col gap-4">
          {filteredLocations.map((loc) => {
            const locRows = stock
              .filter((s) => s.location_id === loc.id && Number(s.quantity) > 0)
              .map((s) => ({ ...s, item: itemMap.get(s.item_id) ?? null }))
              .filter((s) => {
                const q = search.trim().toLowerCase()
                if (!q) return true
                return `${s.item?.name ?? ''} ${s.item?.part_number ?? ''} ${s.bin_location}`.toLowerCase().includes(q)
              })
            return (
              <section key={loc.id} className="flex flex-col gap-2 rounded-lg border bg-card p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="font-semibold">{loc.name}</h2>
                    {loc.notes && <p className="text-xs text-muted-foreground">{loc.notes}</p>}
                  </div>
                  <Badge variant="outline">{locRows.length} SKUs in stock</Badge>
                </div>
                {locRows.length === 0 ? (
                  <p className="text-xs text-muted-foreground">No stock currently recorded here.</p>
                ) : (<>
                  {/* Phones: one card per part (name, then on hand · min · bin · part #); the table from sm up. */}
                  <ul className="flex flex-col divide-y sm:hidden">
                    {locRows.map((row) => {
                      const low = Number(row.min_quantity) > 0 && Number(row.quantity) <= Number(row.min_quantity)
                      return (
                        <li key={row.id} className={`flex flex-col gap-0.5 py-2 ${low ? 'bg-amber-50/70' : ''}`}>
                          <div className="flex items-start justify-between gap-3">
                            <span className="min-w-0 font-medium break-words">
                              {row.item?.name ?? 'Catalog Item'}
                              {low && <Badge variant="outline" className="ml-2 border-amber-300 bg-amber-100 text-amber-900">Low</Badge>}
                            </span>
                            <span className="shrink-0 font-semibold tabular-nums">{Number(row.quantity)} {row.item?.unit ?? ''}</span>
                          </div>
                          <span className="text-sm break-words text-muted-foreground">
                            {[Number(row.min_quantity) ? `Min ${Number(row.min_quantity)}` : '', row.bin_location, row.item?.part_number].filter(Boolean).join(' · ') || 'No bin or part #'}
                          </span>
                        </li>
                      )
                    })}
                  </ul>
                  <div className="hidden overflow-x-auto sm:block">
                    <table className="w-full text-sm [&_td]:px-2 [&_th]:px-2">
                      <thead>
                        <tr className="border-b text-left text-xs text-muted-foreground">
                          <th className="py-1">Item</th>
                          <th>Part #</th>
                          <th>Bin</th>
                          <th className="text-right">On Hand</th>
                          <th className="text-right">Min</th>
                        </tr>
                      </thead>
                      <tbody className="tabular-nums">
                        {locRows.map((row) => {
                          const low = Number(row.min_quantity) > 0 && Number(row.quantity) <= Number(row.min_quantity)
                          return (
                            <tr key={row.id} className={`border-b last:border-b-0 ${low ? 'bg-amber-50/70' : ''}`}>
                              <td className="py-1.5 font-medium">
                                {row.item?.name ?? 'Catalog Item'}
                                {low && <Badge variant="outline" className="ml-2 border-amber-300 bg-amber-100 text-[10px] text-amber-900">Low</Badge>}
                              </td>
                              <td className="font-mono text-xs text-muted-foreground">{row.item?.part_number || '—'}</td>
                              <td className="text-xs text-muted-foreground">{row.bin_location || '—'}</td>
                              <td className="text-right font-semibold">{Number(row.quantity)} {row.item?.unit ?? ''}</td>
                              <td className="text-right text-xs text-muted-foreground">{Number(row.min_quantity) || '—'}</td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                </>)}
              </section>
            )
          })}
        </div>
      )}
    </div>
  )
}
