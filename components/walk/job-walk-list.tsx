'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ClipboardList, MapPin, Plus } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { toast } from 'sonner'
import { CustomerPicker } from '@/components/customer-picker'
import { LoadError } from '@/components/load-error'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { createJobWalk, fetchJobWalks, jobWalksKey, walkStatusMeta } from '@/lib/job-walks'
import { matchesAll } from '@/lib/search'
import { createClient } from '@/lib/supabase/client'
import { captureLocation } from '@/lib/time'

export function JobWalkList({ basePath }: { basePath: '/walks' | '/field/walks' }) {
  const router = useRouter()
  const queryClient = useQueryClient()
  const [creating, setCreating] = useState(false)
  const [q, setQ] = useState('')
  const [title, setTitle] = useState('')
  const [customerName, setCustomerName] = useState('')
  const [siteAddress, setSiteAddress] = useState('')
  const [siteContact, setSiteContact] = useState('')
  // A customer and site from the list, so the estimate made from this walk has them; or a new prospect's typed name.
  const [place, setPlace] = useState<{ customerId: string | null; propertyId: string | null }>({ customerId: null, propertyId: null })

  const load = useQuery({
    queryKey: jobWalksKey,
    queryFn: () => fetchJobWalks(createClient()),
    staleTime: 30_000,
  })

  const create = useMutation({
    mutationFn: async () => {
      const geo = await captureLocation(4000)
      return createJobWalk(createClient(), {
        title: title.trim() || `${customerName.trim() || 'Site'} Walk`,
        customer_id: place.customerId,
        property_id: place.propertyId,
        customer_name: customerName,
        site_address: siteAddress,
        site_contact: siteContact,
        lat: geo.lat,
        lng: geo.lng,
      })
    },
    onSuccess: (walk) => {
      queryClient.invalidateQueries({ queryKey: jobWalksKey })
      toast.success('Job walk started')
      router.push(`${basePath}/${walk.id}`)
    },
    onError: () => toast.error('Couldn’t create job walk'),
  })

  return (
    <div className="flex flex-col gap-4">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-semibold">
            <ClipboardList className="h-5 w-5 text-primary" />
            Job Walks
          </h1>
          <p className="text-sm text-muted-foreground">
            Walk a site on your phone to capture photos, devices, materials, and scope — then convert to an LVE estimate in one click.
          </p>
        </div>
        <Button className="h-11" onClick={() => setCreating((c) => !c)}>
          <Plus className="mr-1.5 h-4 w-4" />
          New Job Walk
        </Button>
      </header>

      <Input type="search" aria-label="Search job walks" placeholder="Search…" className="h-9 w-full sm:w-64" value={q} onChange={(e) => setQ(e.target.value)} />

      {creating && (
        <form
          className="flex flex-col gap-3 rounded-lg border bg-muted/20 p-4"
          onSubmit={(e) => {
            e.preventDefault()
            create.mutate()
          }}
        >
          <div className="text-sm font-semibold">Start New Site Walk</div>
          <div className="flex flex-col gap-1">
            <span className="text-sm font-medium">Customer and site</span>
            <CustomerPicker value={place} refresh={basePath === '/walks'} onChange={(v) => {
              setPlace({ customerId: v.customerId, propertyId: v.propertyId })
              setCustomerName(v.customerName)
              if (v.siteAddress) setSiteAddress(v.siteAddress)
            }} />
            <p className="text-sm text-muted-foreground">Not a customer yet? Leave this and type their name below.</p>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <Input
              className="h-11 bg-background text-base"
              placeholder="Walk title (e.g. Shamrock Barn 2 Cameras)"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
            <Input
              className="h-11 bg-background text-base"
              placeholder="Customer / Prospect name"
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
            />
            <Input
              className="h-11 bg-background text-base"
              placeholder="Site address"
              value={siteAddress}
              onChange={(e) => setSiteAddress(e.target.value)}
            />
            <Input
              className="h-11 bg-background text-base"
              placeholder="On-site contact & phone"
              value={siteContact}
              onChange={(e) => setSiteContact(e.target.value)}
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" className="h-11" disabled={create.isPending}>
              {create.isPending ? 'Starting…' : 'Start Walk & Capture'}
            </Button>
            <Button type="button" variant="outline" className="h-11" onClick={() => setCreating(false)}>
              Cancel
            </Button>
          </div>
        </form>
      )}

      {load.isError ? (
        <LoadError what="job walks" onRetry={() => load.refetch()} />
      ) : load.isLoading ? (
        <p className="text-sm text-muted-foreground">Loading job walks…</p>
      ) : (load.data ?? []).length === 0 ? (
        <p className="rounded-md border p-6 text-sm text-muted-foreground">
          No job walks yet. Tap <strong>New Job Walk</strong> when you arrive on site to collect photos, devices, and materials for a quote.
        </p>
      ) : (
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {(load.data ?? []).filter((w) => matchesAll([w.title, w.customer_name, w.site_address], q)).map((w) => {
            const meta = walkStatusMeta(w.status)
            return (
              <li key={w.id} className="rounded-lg border bg-card p-4 transition-colors hover:bg-muted/20">
                <Link href={`${basePath}/${w.id}`} className="flex flex-col gap-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-semibold break-words">{w.title}</span>
                    <Badge variant="outline" className={meta.tone}>{meta.label}</Badge>
                  </div>
                  {w.customer_name && <div className="text-sm font-medium text-muted-foreground">{w.customer_name}</div>}
                  {w.site_address && (
                    <div className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                      <MapPin className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">{w.site_address}</span>
                    </div>
                  )}
                  <div className="text-xs text-muted-foreground">Walk date: {w.walk_date}</div>
                </Link>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
