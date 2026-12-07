'use client'

// Office only (/inventory): the crew-safe board plus, with See costs (money.costs), unit cost and value per row and the
// Value on hand card; with Receive and adjust stock (purchasing.receive), the Receive items sheet. Never imported by a /my or /field screen (lib/tech.test.ts).
import { cn } from 'cn'
import { useQuery } from '@tanstack/react-query'
import { PackagePlus } from 'lucide-react'
import Link from 'next/link'
import { useMemo, useState } from 'react'
import { InventoryBoard } from '@/components/inventory/inventory-board'
import { ReceiveSheet } from '@/components/inventory/office-receive-sheet'
import { usePerm } from '@/components/perms'
import { Button } from '@/components/ui/button'
import { CARD_BODY, CARD_ROW, CARD_ROWS, StudioCard } from '@/components/ui/studio-page'
import {
  crewCatalogKey, fetchCrewCatalogItems, fetchInventoryLocations, fetchInventoryStock, inventoryLocationsKey, inventoryStockKey,
} from '@/lib/inventory'
import { fetchItemCosts, itemCostsKey, rowValueCents, stockValue } from '@/lib/inventory-value'
import { formatCents, formatUnitCost } from '@/lib/money'
import { createClient } from '@/lib/supabase/client'

export function OfficeInventory() {
  const [receiving, setReceiving] = useState(false)
  const seeCosts = usePerm('money.costs')
  const canReceive = usePerm('purchasing.receive')
  // The same keys as the board's own loads, so these share its requests and cache.
  const costs = useQuery({ queryKey: itemCostsKey, queryFn: () => fetchItemCosts(createClient()), staleTime: 60_000, enabled: seeCosts })
  const locations = useQuery({ queryKey: inventoryLocationsKey, queryFn: () => fetchInventoryLocations(createClient()), staleTime: 60_000 })
  const stock = useQuery({ queryKey: inventoryStockKey, queryFn: () => fetchInventoryStock(createClient()), refetchInterval: 30_000 })
  const catalog = useQuery({ queryKey: crewCatalogKey, queryFn: () => fetchCrewCatalogItems(createClient()), staleTime: 5 * 60_000 })

  const value = useMemo(
    () => (costs.data && locations.data && stock.data ? stockValue(stock.data, costs.data, locations.data) : null),
    [costs.data, locations.data, stock.data],
  )
  const names = useMemo(() => new Map((catalog.data ?? []).map((c) => [c.id, c])), [catalog.data])
  const costMap = seeCosts ? costs.data : undefined

  const top = seeCosts && value && (
    <StudioCard title="Value on hand" actions={<span className="text-ink-muted max-sm:text-base">At today’s catalog cost</span>}>
      <div className="grid gap-4 md:grid-cols-[minmax(0,14rem)_minmax(0,1fr)]">
        <div className={cn(CARD_BODY, 'flex flex-col justify-center')}>
          <span className="text-xs text-ink-muted max-sm:text-base">Total</span>
          <span data-testid="inventory-total-value" className="text-[28px] leading-tight font-bold text-ink tabular-nums">{formatCents(value.totalCents)}</span>
        </div>
        <ul className={cn(CARD_ROWS, 'md:border-l md:border-line2')} aria-label="Value per location">
          {value.byLocation.length === 0 && <li className={cn(CARD_ROW, 'text-ink-muted max-sm:text-base')}>Nothing in stock yet.</li>}
          {value.byLocation.map((l) => (
            <li key={l.id} className={cn(CARD_ROW, 'justify-between text-sm max-sm:text-base')}>
              <span className="min-w-0 break-words text-ink2">{l.name}</span>
              <span className="shrink-0 font-semibold text-ink tabular-nums">{formatCents(l.cents)}</span>
            </li>
          ))}
        </ul>
      </div>
      {value.noCost.length > 0 && (
        <details className={cn(CARD_BODY, 'border-t border-line2 text-sm max-sm:text-base')}>
          <summary className="flex min-h-11 cursor-pointer items-center font-medium text-status-prog-ink">
            {value.noCost.length} {value.noCost.length === 1 ? 'item has' : 'items have'} no cost (counted as $0)
          </summary>
          <ul className="mt-1 flex flex-col gap-1 text-ink2">
            {value.noCost.map((id) => {
              const it = names.get(id)
              return <li key={id}>{it?.name ?? 'Catalog item'}{it?.part_number && <span className="ml-2 font-mono text-ink-muted">{it.part_number}</span>}</li>
            })}
          </ul>
          <Link href="/library/items" className="mt-2 inline-flex min-h-11 items-center font-medium text-navy underline-offset-4 hover:underline">Fix costs in Items</Link>
        </details>
      )}
    </StudioCard>
  )

  return (
    <>
      <InventoryBoard
        canManage
        office={{
          top,
          actions: canReceive && (
            <Button className="h-9 max-lg:h-11 max-sm:text-base" onClick={() => setReceiving(true)}>
              <PackagePlus className="mr-1.5 h-4 w-4" />
              Receive items
            </Button>
          ),
          columns: costMap && {
            heads: ['Unit cost', 'Value'],
            cells: (itemId, quantity) => {
              const cost = costMap.get(itemId) ?? 0
              return [cost > 0 ? formatUnitCost(cost) : '', formatCents(rowValueCents(quantity, cost))]
            },
          },
        }}
      />
      {receiving && <ReceiveSheet onClose={() => setReceiving(false)} />}
    </>
  )
}
