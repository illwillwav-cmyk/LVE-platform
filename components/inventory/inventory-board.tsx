'use client'

// Crew-safe Warehouse, Tech Van, and Field/Site Inventory board.
// Zero cost, price, or money imports — safe on Office (/inventory), Supervisor (/field/inventory), and Tech (/my/inventory).
import { cn } from 'cn'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, ArrowLeftRight, Plus } from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { LoadError } from '@/components/load-error'
import { Segmented } from '@/components/plans/pin-list'
import { LargeTitle } from '@/components/tech/ui/large-title'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ROW_EDGE, StatusChip } from '@/components/ui/status-chip'
import {
  CARD_BODY, CARD_COUNT, CARD_ROW, CARD_ROWS, CELL_SUB, EmptyState, PageHead, StudioCard, TBL, TBL_CELL, TBL_HEAD,
} from '@/components/ui/studio-page'
import {
  consumeJobsKey, createInventoryLocation, crewCatalogKey, fetchConsumeJobs, fetchCrewCatalogItems, fetchInventoryLocations,
  fetchInventoryStock, fetchInventoryTransactions, inventoryLocationsKey, inventoryStockKey,
  inventoryTxKey, LOCATION_TYPE_LABELS, recordInventoryTransaction,
  type InventoryTxType, type LocationType,
} from '@/lib/inventory'
import { jobLabel, profilesQuery } from '@/lib/job-common'
import { createClient } from '@/lib/supabase/client'

type Tab = LocationType | 'activity'

const TABS: { id: Tab; label: string }[] = [
  { id: 'warehouse', label: 'Warehouse' },
  { id: 'tech_van', label: 'Tech Vans' },
  { id: 'site', label: 'Field / Site' },
  { id: 'activity', label: 'Activity Log' },
]
// Phones: finger-sized controls with 16 px text (the crew pages' rule); the office desktop keeps its compact sizes.
const CTRL = 'h-10 max-lg:h-11 max-sm:text-base'
const SELECT = `${CTRL} rounded-md border border-line bg-surface px-2 text-sm`

// The office page's extras (components/inventory/office-inventory.tsx): a card over the stock, a page action, and extra
// columns whose cells arrive as finished text ('' for none). The board itself never knows what they hold, so it stays crew safe.
export interface InventoryOfficeSlots {
  top?: ReactNode
  actions?: ReactNode
  columns?: { heads: string[]; cells: (itemId: string, quantity: number) => string[] }
}

// `phone`: the field and tech pages (LargeTitle in their own <main>); the office page wraps the board in StudioPage.
export function InventoryBoard({ canManage, phone = false, office }: { canManage: boolean; phone?: boolean; office?: InventoryOfficeSlots }) {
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
      // Adjust sets the count, so 0 (an empty bin) is allowed there; every other movement needs more than 0.
      if (!qty.trim() || !Number.isFinite(n) || n < 0 || (n === 0 && txType !== 'adjust')) {
        throw new Error(txType === 'adjust' ? 'Enter a count of 0 or more' : 'Enter a quantity greater than 0')
      }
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

  const lowChip = lowStockCount > 0 && (
    <StatusChip tone="prog" icon={<AlertTriangle aria-hidden />} className="tracking-normal normal-case max-sm:h-8 max-sm:text-base">{lowStockCount} low stock</StatusChip>
  )
  const actions = (
    <div className="flex flex-wrap gap-2">
      {office?.actions}
      <Button className="h-9 max-lg:h-11 max-sm:text-base" onClick={() => setShowTx((s) => !s)}>
        <ArrowLeftRight className="mr-1.5 h-4 w-4" />
        Move / Update Stock
      </Button>
      {canManage && (
        <Button variant="outline" className="h-9 bg-surface max-lg:h-11 max-sm:text-base" onClick={() => setShowAddLoc((s) => !s)}>
          <Plus className="mr-1.5 h-4 w-4" />
          Add Van / Site
        </Button>
      )}
    </div>
  )

  return (
    <div className="flex flex-col gap-4">
      {phone ? (
        <div className="flex flex-col gap-3">
          <LargeTitle title="Inventory" eyebrow={lowChip || undefined} />
          {actions}
        </div>
      ) : (
        <PageHead eyebrow={<>Warehouse, vans and sites{lowChip}</>} title="Inventory" actions={actions} />
      )}
      {office?.top}

      {showAddLoc && canManage && (
        <StudioCard title="Add Inventory Location">
          <form
            className={`${CARD_BODY} flex flex-col gap-3`}
            onSubmit={(e) => {
              e.preventDefault()
              addLocation.mutate()
            }}
          >
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <Input
                className="h-11 bg-surface max-sm:text-base"
                placeholder="Name (e.g. Van 2 — Sam, Clover Site)"
                value={locName}
                onChange={(e) => setLocName(e.target.value)}
              />
              <select
                className="h-11 rounded-md border border-line bg-surface px-3 text-sm max-sm:text-base"
                value={locType}
                onChange={(e) => setLocType(e.target.value as LocationType)}
              >
                <option value="warehouse">Warehouse</option>
                <option value="tech_van">Tech Van</option>
                <option value="site">Field / Site</option>
              </select>
              {locType === 'tech_van' && (
                <select
                  className="h-11 rounded-md border border-line bg-surface px-3 text-sm max-sm:text-base"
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
              <Button type="submit" className="max-lg:h-11 max-sm:text-base" disabled={addLocation.isPending}>Save Location</Button>
              <Button type="button" variant="outline" className="max-lg:h-11 max-sm:text-base" onClick={() => setShowAddLoc(false)}>Cancel</Button>
            </div>
          </form>
        </StudioCard>
      )}

      {showTx && (
        <StudioCard title="Move / Update Stock">
          <form
            className={`${CARD_BODY} flex flex-col gap-3`}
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
                  aria-pressed={txType === t}
                  className="capitalize max-lg:h-11 max-sm:text-base"
                  onClick={() => setTxType(t)}
                >
                  {t === 'consume' ? 'Use on Job' : t}
                </Button>
              ))}
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div className="flex flex-col gap-1">
                <Label className="max-sm:text-base">Item</Label>
                <Input
                  className={`${CTRL} bg-surface`}
                  placeholder="Search item by name or part #…"
                  value={itemSearch}
                  onChange={(e) => setItemSearch(e.target.value)}
                />
                <select
                  className={SELECT}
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
                  <Label className="max-sm:text-base">{txType === 'adjust' ? 'New Qty' : 'Quantity'}</Label>
                  <Input
                    type="number"
                    step="any"
                    min={txType === 'adjust' ? '0' : '0.01'}
                    className={`${CTRL} bg-surface`}
                    value={qty}
                    onChange={(e) => setQty(e.target.value)}
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <Label className="max-sm:text-base">Bin / Shelf (optional)</Label>
                  <Input
                    className={`${CTRL} bg-surface`}
                    placeholder="Aisle 2 / Shelf B"
                    value={bin}
                    onChange={(e) => setBin(e.target.value)}
                  />
                </div>
                {(txType === 'receive' || txType === 'adjust') && (
                  <div className="flex flex-col gap-1">
                    <Label className="max-sm:text-base">Min Stock Alert</Label>
                    <Input
                      type="number"
                      step="any"
                      min="0"
                      className={`${CTRL} bg-surface`}
                      placeholder="e.g. 5"
                      value={minQty}
                      onChange={(e) => setMinQty(e.target.value)}
                    />
                  </div>
                )}
                <div className="flex flex-col gap-1">
                  <Label className="max-sm:text-base">Note</Label>
                  <Input
                    className={`${CTRL} bg-surface`}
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
                  <Label className="max-sm:text-base">Job</Label>
                  <select
                    aria-label="Job"
                    className="h-11 rounded-md border border-line bg-surface px-2 text-base"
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
                  <Label className="max-sm:text-base">From Location</Label>
                  <select
                    className={SELECT}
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
                  <Label className="max-sm:text-base">To Location</Label>
                  <select
                    className={SELECT}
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
              <Button type="submit" className="max-lg:h-11 max-sm:text-base" disabled={runTx.isPending}>
                {runTx.isPending ? 'Saving…' : 'Record Transaction'}
              </Button>
              <Button type="button" variant="outline" className="max-lg:h-11 max-sm:text-base" onClick={() => setShowTx(false)}>Cancel</Button>
            </div>
          </form>
        </StudioCard>
      )}

      {/* Tabs + Search. Phones: two even rows of finger-sized tabs and a full-width filter. */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Segmented label="Stock view" value={tab} onChange={setTab} options={TABS}
          className="grid w-full grid-cols-2 sm:inline-flex sm:w-auto max-sm:[&>button]:text-base" />
        {tab !== 'activity' && (
          <Input
            className="h-9 w-full bg-surface max-lg:h-11 max-sm:text-base sm:w-64"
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
      {(locationsLoad.isError || stockLoad.isError) && !(locationsLoad.data && stockLoad.data) ? null : tab === 'activity' ? (
        <StudioCard title="Activity" count={txLoad.data?.length}>
          {txLoad.data?.length === 0 && <EmptyState>No stock moves yet.</EmptyState>}
          {/* Phones: one row per move; the table from sm up. */}
          <ul className={cn(CARD_ROWS, 'sm:hidden')}>
            {(txLoad.data ?? []).map((tx) => {
              const from = tx.from_location_id ? locMap.get(tx.from_location_id)?.name : null
              const to = tx.to_location_id ? locMap.get(tx.to_location_id)?.name : null
              return (
                <li key={tx.id} className={cn(CARD_ROW, 'flex-col items-stretch gap-0.5')}>
                  <div className="flex items-start justify-between gap-3">
                    <span className="min-w-0 font-semibold break-words text-ink">
                      <StatusChip tone="navy" className="mr-2 align-middle capitalize max-sm:h-7 max-sm:text-base">{tx.transaction_type}</StatusChip>
                      {itemMap.get(tx.item_id)?.name ?? 'Item'}
                    </span>
                    <span className="shrink-0 font-semibold text-ink tabular-nums">{Number(tx.quantity)}</span>
                  </div>
                  <span className="text-base break-words text-ink-muted">
                    {[new Date(tx.created_at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }),
                      [from, to].filter(Boolean).join(' → '), tx.performed_by_name, tx.note].filter(Boolean).join(' · ')}
                  </span>
                </li>
              )
            })}
          </ul>
          <div className="hidden overflow-x-auto sm:block">
            <table className={TBL}>
              <thead>
                <tr>
                  <th className={TBL_HEAD}>When</th>
                  <th className={TBL_HEAD}>Action</th>
                  <th className={TBL_HEAD}>Item</th>
                  <th className={cn(TBL_HEAD, 'text-right')}>Qty</th>
                  <th className={TBL_HEAD}>From → To</th>
                  <th className={TBL_HEAD}>By</th>
                  <th className={TBL_HEAD}>Note</th>
                </tr>
              </thead>
              <tbody>
                {(txLoad.data ?? []).map((tx) => {
                  const it = itemMap.get(tx.item_id)
                  const from = tx.from_location_id ? locMap.get(tx.from_location_id)?.name : null
                  const to = tx.to_location_id ? locMap.get(tx.to_location_id)?.name : null
                  return (
                    <tr key={tx.id}>
                      <td className={cn(TBL_CELL, 'whitespace-nowrap text-ink-muted')}>
                        {new Date(tx.created_at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
                      </td>
                      <td className={TBL_CELL}><StatusChip tone="navy" className="capitalize">{tx.transaction_type}</StatusChip></td>
                      <td className={cn(TBL_CELL, 'font-semibold text-ink')}>{it?.name ?? 'Item'}</td>
                      <td className={cn(TBL_CELL, 'text-right tabular-nums')}>{Number(tx.quantity)}</td>
                      <td className={cn(TBL_CELL, 'text-ink-muted')}>{[from, to].filter(Boolean).join(' → ') || '—'}</td>
                      <td className={cn(TBL_CELL, 'text-ink2')}>{tx.performed_by_name || '—'}</td>
                      <td className={cn(TBL_CELL, 'text-ink-muted')}>{tx.note || '—'}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </StudioCard>
      ) : filteredLocations.length === 0 ? (
        <StudioCard title={TABS.find((t) => t.id === tab)!.label} count={0}>
          <EmptyState>
            No {LOCATION_TYPE_LABELS[tab]} locations yet.
            {canManage && <> Click <strong>Add Van / Site</strong> to create one.</>}
          </EmptyState>
        </StudioCard>
      ) : (
        <div className="flex flex-col gap-4">
          {filteredLocations.map((loc) => {
            const locRows = stock
              .filter((s) => s.location_id === loc.id && Number(s.quantity) > 0)
              .map((s) => ({ ...s, item: itemMap.get(s.item_id) ?? null }))
              .filter((s) => {
                const q = search.trim().toLowerCase()
                if (!q) return true
                return `${s.item?.name ?? ''} ${s.item?.manufacturer ?? ''} ${s.item?.part_number ?? ''} ${s.bin_location}`.toLowerCase().includes(q)
              })
            return (
              <StudioCard key={loc.id} title={loc.name} actions={<span className={CARD_COUNT}>{locRows.length} SKUs in stock</span>}>
                {loc.notes && <p className={cn(CARD_BODY, 'border-b border-line2 text-xs text-ink-muted')}>{loc.notes}</p>}
                {locRows.length === 0 ? (
                  <EmptyState>No stock currently recorded here.</EmptyState>
                ) : (<>
                  {/* Phones: one row per part (name, then on hand · min · bin · part #); the table from sm up. */}
                  <ul className={cn(CARD_ROWS, 'sm:hidden')}>
                    {locRows.map((row) => {
                      const low = Number(row.min_quantity) > 0 && Number(row.quantity) <= Number(row.min_quantity)
                      return (
                        <li key={row.id} className={cn(CARD_ROW, 'flex-col items-stretch gap-0.5', low && ROW_EDGE.prog)}>
                          <div className="flex items-start justify-between gap-3">
                            <span className="min-w-0 font-semibold break-words text-ink">
                              {row.item?.name ?? 'Catalog Item'}
                              {low && <StatusChip tone="prog" icon={<AlertTriangle aria-hidden />} className="ml-2 align-middle max-sm:h-7 max-sm:text-base">Low</StatusChip>}
                            </span>
                            <span className="shrink-0 font-semibold text-ink tabular-nums">{Number(row.quantity)} {row.item?.unit ?? ''}</span>
                          </div>
                          <span className="text-base break-words text-ink-muted">
                            {[row.item?.manufacturer, row.item?.part_number, row.bin_location, Number(row.min_quantity) ? `Min ${Number(row.min_quantity)}` : '',
                              ...(office?.columns?.cells(row.item_id, Number(row.quantity)).map((c, i) => c && `${office.columns!.heads[i]} ${c}`) ?? [])].filter(Boolean).join(' · ') || 'No bin or part #'}
                          </span>
                        </li>
                      )
                    })}
                  </ul>
                  <div className="hidden overflow-x-auto sm:block">
                    <table className={TBL}>
                      <thead>
                        <tr>
                          <th className={TBL_HEAD}>Item</th>
                          <th className={TBL_HEAD}>Bin</th>
                          <th className={cn(TBL_HEAD, 'text-right')}>On Hand</th>
                          <th className={cn(TBL_HEAD, 'text-right')}>Min</th>
                          {office?.columns?.heads.map((h) => <th key={h} className={cn(TBL_HEAD, 'text-right')}>{h}</th>)}
                        </tr>
                      </thead>
                      <tbody className="tabular-nums">
                        {locRows.map((row) => {
                          const low = Number(row.min_quantity) > 0 && Number(row.quantity) <= Number(row.min_quantity)
                          return (
                            <tr key={row.id}>
                              <td className={TBL_CELL}>
                                <span className="font-semibold text-ink">{row.item?.name ?? 'Catalog Item'}</span>
                                {low && <StatusChip tone="prog" icon={<AlertTriangle aria-hidden />} className="ml-2 align-middle">Low</StatusChip>}
                                {(row.item?.manufacturer || row.item?.part_number) && (
                                  <span className={CELL_SUB}>
                                    {row.item.manufacturer}{row.item.manufacturer && row.item.part_number && ' · '}
                                    {row.item.part_number && <span className="font-mono">{row.item.part_number}</span>}
                                  </span>
                                )}
                              </td>
                              <td className={cn(TBL_CELL, 'text-ink-muted')}>{row.bin_location || '—'}</td>
                              <td className={cn(TBL_CELL, 'text-right font-semibold text-ink')}>{Number(row.quantity)} {row.item?.unit ?? ''}</td>
                              <td className={cn(TBL_CELL, 'text-right text-ink-muted')}>{Number(row.min_quantity) || '—'}</td>
                              {office?.columns?.cells(row.item_id, Number(row.quantity)).map((c, i) => (
                                <td key={i} className={cn(TBL_CELL, 'text-right whitespace-nowrap text-ink2')}>{c || '—'}</td>
                              ))}
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                </>)}
              </StudioCard>
            )
          })}
        </div>
      )}
    </div>
  )
}
