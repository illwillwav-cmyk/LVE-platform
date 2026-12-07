'use client'

import { useQuery } from '@tanstack/react-query'
import { customersQuery } from '@/components/customer-picker'
import type { PlaceFilter } from '@/lib/place-filter'

const address = (p: { street1: string; street2: string; city: string }) => [p.street1, p.street2, p.city].filter(Boolean).join(', ')
const select = 'h-8 min-w-0 max-w-full rounded-md border bg-background px-2 text-sm max-lg:h-11 pointer-coarse:h-11'

// Customer, then that customer's sites. An id in the URL that is not in the list (archived) still filters.
// Clear shows whenever either is set (a link can carry ?site= alone); the task views have their own Clear, so pass clear={false}.
export function PlaceFilterSelect({ value, onChange, clear = true }: { value: PlaceFilter; onChange: (f: PlaceFilter) => void; clear?: boolean }) {
  const { data: customers = [], isSuccess, isError } = useQuery(customersQuery)
  const missing = (what: string) => (isSuccess ? `Archived ${what}` : isError ? `Unknown ${what}` : 'Loading…')
  const chosen = customers.find((c) => c.id === value.customerId)
  const sites = chosen?.properties ?? []
  return (
    <>
      <select aria-label="Customer filter" className={select} value={value.customerId ?? ''}
        onChange={(e) => onChange({ customerId: e.target.value || null, siteId: null })}>
        <option value="">All customers</option>
        {value.customerId && !chosen && <option value={value.customerId}>{missing('customer')}</option>}
        {customers.map((c) => <option key={c.id} value={c.id}>{c.company_name || c.name}</option>)}
      </select>
      <select aria-label="Site filter" className={select} value={value.siteId ?? ''} disabled={!value.customerId}
        onChange={(e) => onChange({ ...value, siteId: e.target.value || null })}>
        <option value="">All sites</option>
        {value.siteId && !sites.some((p) => p.id === value.siteId) && <option value={value.siteId}>{missing('site')}</option>}
        {sites.map((p) => <option key={p.id} value={p.id}>{address(p) || 'No address'}</option>)}
      </select>
      {clear && (value.customerId || value.siteId) && (
        <button type="button" className="text-sm underline" onClick={() => onChange({ customerId: null, siteId: null })}>Clear</button>
      )}
      {isError && <span role="alert" className="text-sm text-destructive">Could not load customers</span>}
    </>
  )
}
