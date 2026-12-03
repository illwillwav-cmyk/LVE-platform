'use client'

// Crew-safe: quantities only. Records the same "Use on Job" stock movement as the Stock tab (record_inventory_transaction).
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useId, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { PHOENIX } from '@/lib/az-clock'
import {
  crewCatalogKey, fetchCrewCatalogItems, fetchInventoryLocations, fetchInventoryStock, fetchJobStockUsed,
  inventoryLocationsKey, inventoryStockKey, inventoryTxKey, jobStockUsedKey, pickedPart, recordInventoryTransaction,
} from '@/lib/inventory'
import { createClient } from '@/lib/supabase/client'
import type { MyJob } from '@/lib/tech'

const field = 'h-11 w-full min-w-0 rounded-md border bg-background px-3 text-base'

export function PartsUsed({ jobId, userId, materials }: { jobId: string; userId: string; materials: MyJob['materials'] }) {
  const uid = useId()
  const queryClient = useQueryClient()
  const locations = useQuery({ queryKey: inventoryLocationsKey, queryFn: () => fetchInventoryLocations(createClient()), staleTime: 60_000 })
  const stock = useQuery({ queryKey: inventoryStockKey, queryFn: () => fetchInventoryStock(createClient()) })
  const catalog = useQuery({ queryKey: crewCatalogKey, queryFn: () => fetchCrewCatalogItems(createClient()), staleTime: 5 * 60_000 })
  const used = useQuery({ queryKey: jobStockUsedKey(jobId), queryFn: () => fetchJobStockUsed(createClient(), jobId) })

  const [fromPicked, setFrom] = useState('')
  const [itemId, setItemId] = useState('')
  const [qty, setQty] = useState('1')
  // One key per submission: a double tap or a resend after a lost reply records once. A new key after a save or an edit.
  const [requestId, setRequestId] = useState(() => crypto.randomUUID())
  const edited = () => setRequestId(crypto.randomUUID())

  // A tech can't read the items table (it holds costs), so names come from the crew catalogue.
  // Places that hold something; the tech's own van is picked first.
  const places = useMemo(() => {
    const stocked = new Set((stock.data ?? []).filter((s) => Number(s.quantity) > 0).map((s) => s.location_id))
    // The picked place stays listed after its last part is used, so the picker never moves to another place.
    return (locations.data ?? []).filter((l) => stocked.has(l.id) || l.id === fromPicked)
      .sort((a, b) => Number(b.profile_id === userId) - Number(a.profile_id === userId))
  }, [fromPicked, locations.data, stock.data, userId])
  const from = fromPicked || places[0]?.id || ''

  // What that place holds, this job's materials first.
  const items = useMemo(() => {
    const names = new Map((catalog.data ?? []).map((c) => [c.id, c]))
    const onJob = new Set(materials.map((m) => m.item_id).filter(Boolean))
    return (stock.data ?? [])
      .filter((s) => s.location_id === from && Number(s.quantity) > 0 && names.has(s.item_id))
      .map((s) => ({ id: s.item_id, have: Number(s.quantity), onJob: onJob.has(s.item_id), name: names.get(s.item_id)!.name, unit: names.get(s.item_id)!.unit }))
      .sort((a, b) => Number(b.onJob) - Number(a.onJob) || a.name.localeCompare(b.name))
  }, [catalog.data, from, materials, stock.data])
  const item = pickedPart(items, itemId)
  const usedUp = itemId !== '' && !item

  const record = useMutation({
    mutationFn: () => {
      const n = Number(qty)
      if (!item) throw new Error('Pick a part')
      if (!Number.isFinite(n) || n <= 0) throw new Error('Enter how many you used')
      if (n > item.have) throw new Error(`Only ${item.have} there`)
      return recordInventoryTransaction(createClient(), { type: 'consume', itemId: item.id, quantity: n, fromLocationId: from, jobId, requestId })
    },
    onSuccess: (tx) => {
      setFrom(from)   // stays on this place and part, even when that was the last of it here
      setItemId(tx.item_id)
      setQty('1')
      edited()
      for (const queryKey of [inventoryStockKey, inventoryTxKey, jobStockUsedKey(jobId)]) void queryClient.invalidateQueries({ queryKey })
      toast('Parts used recorded.')
    },
  })

  return (
    <div className="flex flex-col gap-3 text-base">
      {!locations.data || !stock.data || !catalog.data ? (
        <p className="text-muted-foreground">{locations.isError || stock.isError || catalog.isError ? 'Could not load your stock. Try again.' : 'Loading…'}</p>
      ) : places.length === 0 ? (
        <p className="text-muted-foreground">No stock to take parts from. Your van and the warehouse are empty.</p>
      ) : (
        <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); record.mutate() }}>
          <div className="flex flex-col gap-1">
            <label htmlFor={`${uid}from`} className="font-medium">Taken from</label>
            <select id={`${uid}from`} className={field} value={from} onChange={(e) => { setFrom(e.target.value); setItemId(''); edited() }}>
              {places.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor={`${uid}part`} className="font-medium">Part</label>
            <select id={`${uid}part`} className={field} value={item?.id ?? itemId} onChange={(e) => { setItemId(e.target.value); edited() }}>
              {usedUp ? <option value={itemId}>{catalog.data.find((c) => c.id === itemId)?.name ?? 'Part'}: none left</option> : null}
              {items.map((i) => <option key={i.id} value={i.id}>{i.name}{i.onJob ? ' (on this job)' : ''}: {i.have} {i.unit} there</option>)}
            </select>
            {usedUp ? <p role="status" className="text-muted-foreground">None left here. Pick another part.</p> : null}
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor={`${uid}qty`} className="font-medium">How many</label>
            <input id={`${uid}qty`} className={field} type="number" inputMode="decimal" min="0" step="any" value={qty} onChange={(e) => { setQty(e.target.value); edited() }} />
          </div>
          <Button type="submit" className="h-11 w-full text-base" disabled={record.isPending || !item}>
            {record.isPending ? 'Recording…' : 'Record parts used'}
          </Button>
          {record.isError ? <p role="alert" className="break-words text-destructive">{record.error.message}</p> : null}
        </form>
      )}

      <div className="flex flex-col gap-1">
        <h3 className="font-semibold">Used on this job</h3>
        {!used.data ? (
          <p className="text-muted-foreground">{used.isError ? 'Could not load.' : 'Loading…'}</p>
        ) : used.data.length === 0 ? (
          <p className="text-muted-foreground">Nothing recorded yet.</p>
        ) : (
          <ul aria-label="Parts used on this job" className="flex flex-col">
            {used.data.map((r) => (
              <li key={r.id} className="flex flex-wrap justify-between gap-x-3 border-b py-2 last:border-b-0">
                <span className="break-words">{Number(r.quantity)} × {r.item?.name ?? catalog.data?.find((c) => c.id === r.item_id)?.name ?? 'Part'}</span>
                <span className="text-muted-foreground">{r.from?.name} · {r.performed_by_name} · {new Date(r.created_at).toLocaleDateString('en-US', { timeZone: PHOENIX, month: 'short', day: 'numeric' })}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}
