'use client'

import { cn } from 'cn'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { LoadError } from '@/components/load-error'
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { fetchAll } from '@/lib/paging'
import { matchesAll } from '@/lib/search'
import { createClient } from '@/lib/supabase/client'

export const customersQuery = {
  queryKey: ['customers'],
  staleTime: 5 * 60_000,
  queryFn: () => {
    const db = createClient()
    return fetchAll((from, to) =>
      db.from('customers')
        .select('id, name, company_name, email, phone, emails, phones, properties(id, street1, street2, city, name)')
        .eq('is_archived', false)
        .eq('properties.is_archived', false)
        .order('name')
        .order('id')
        .range(from, to))
  },
}

const address = (p: { street1: string; street2: string; city: string }) => [p.street1, p.street2, p.city].filter(Boolean).join(', ')

// Typing any email, phone, site name or street finds the customer, not just its name.
type Contact = { address?: string; number?: string }
export function pickerKeywords(c: { name: string; company_name: string; email: string; phone: string; emails: unknown; phones: unknown;
  properties: { street1: string; city: string; name: string }[] }): string[] {
  const contacts = [...(c.emails as Contact[]), ...(c.phones as Contact[])].map((x) => x.address ?? x.number ?? '')
  return [c.name, c.company_name, c.email, c.phone, ...contacts, ...c.properties.flatMap((p) => [p.name, p.street1, p.city])]
    .filter(Boolean)
}

export const PICKER_CAP = 50

export function pickCustomers<C extends Parameters<typeof pickerKeywords>[0]>(
  all: C[],
  query: string,
  cap = PICKER_CAP,
): { shown: C[]; total: number } {
  const matched = all.filter((c) => matchesAll(pickerKeywords(c), query))
  return { shown: matched.slice(0, cap), total: matched.length }
}

export type PickedPlace = { customerId: string; propertyId: string | null; customerName: string; siteAddress: string }
export function CustomerPicker({ value, onChange, refresh = true, site = true, touch = false }: {
  value: { customerId: string | null; propertyId: string | null }
  onChange: (v: PickedPlace) => void
  refresh?: boolean   // the background Jobber refresh is office only; supervisors' screens turn it off
  site?: boolean      // false: pick only the customer, no Site select
  touch?: boolean     // Studio pages on a phone: 44 px search and Site, 16 px text so iOS doesn't zoom on tap
}) {
  const queryClient = useQueryClient()
  const load = useQuery(customersQuery)
  const [syncFailed, setSyncFailed] = useState(false)
  const [query, setQuery] = useState('')

  // Refresh from Jobber in the background; the server skips it if a sync ran in the last 15 minutes.
  useEffect(() => {
    if (!refresh) return
    fetch('/api/jobber/sync', { method: 'POST', body: '{}' })
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        if (!(await res.json()).skipped) queryClient.invalidateQueries({ queryKey: ['customers'] })
      })
      .catch(() => setSyncFailed(true))
  }, [queryClient, refresh])

  if (load.isError && !load.data) return <LoadError what="customers" onRetry={() => load.refetch()} />
  const customers = load.data ?? []
  const chosen = customers.find((c) => c.id === value.customerId)
  const { shown, total } = pickCustomers(customers, query)

  return (
    <div className="flex flex-col gap-2 text-sm">
      {syncFailed && <p className="text-muted-foreground">Couldn&apos;t refresh from Jobber — showing saved customers</p>}
      <Command shouldFilter={false} className={cn('rounded-md border', touch && 'max-lg:**:data-[slot=input-group]:h-11! max-sm:**:data-[slot=command-input]:text-base')}>
        <CommandInput placeholder="Search customers" value={query} onValueChange={setQuery} />
        <CommandList>
          <CommandEmpty>{load.isPending ? 'Loading…' : 'No customer found. Add it on the Customers page, or in Jobber and Sync.'}</CommandEmpty>
          {shown.map((c) => (
            <CommandItem
              key={c.id}
              value={c.id}
              data-checked={c.id === value.customerId}
              onSelect={() => {
                const only = c.properties.length === 1 ? c.properties[0] : null
                onChange({ customerId: c.id, propertyId: only?.id ?? null, customerName: c.company_name || c.name, siteAddress: only ? address(only) : '' })
              }}
            >
              {c.name}
              {c.company_name && <span className="text-muted-foreground">{c.company_name}</span>}
            </CommandItem>
          ))}
        </CommandList>
        {total > PICKER_CAP && (
          <p className="border-t px-3 py-1.5 text-xs text-muted-foreground">
            Showing {shown.length.toLocaleString()} of {total.toLocaleString()}. Type more to narrow it.
          </p>
        )}
      </Command>
      {chosen && site && (
        <select
          aria-label="Site"
          className={cn('h-8 rounded-md border bg-background px-2', touch && 'max-lg:min-h-11! max-sm:text-base')}
          value={value.propertyId ?? ''}
          onChange={(e) => {
            const site = chosen.properties.find((p) => p.id === e.target.value)
            onChange({ customerId: chosen.id, propertyId: site?.id ?? null, customerName: chosen.company_name || chosen.name, siteAddress: site ? address(site) : '' })
          }}
        >
          <option value="">{chosen.properties.length ? 'Choose a site' : 'No sites in Jobber'}</option>
          {chosen.properties.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name ? `${p.name} · ${address(p)}` : address(p)}
            </option>
          ))}
        </select>
      )}
    </div>
  )
}
