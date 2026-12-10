'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, CircleDot, Eye, MapPin, Plus } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { toast } from 'sonner'
import { CustomerPicker } from '@/components/customer-picker'
import { LoadError } from '@/components/load-error'
import { LargeTitle } from '@/components/tech/ui/large-title'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { WalkPeoplePicker } from '@/components/walk/walk-assignees'
import { ROW_EDGE, StatusChip } from '@/components/ui/status-chip'
import { CARD_BODY, CARD_ROWS, EmptyState, PageHead, StudioCard } from '@/components/ui/studio-page'
import { addWalkAssignees, createJobWalk, fetchJobWalks, jobWalksKey, walkStatusMeta, walkTone } from '@/lib/job-walks'
import { matchesAll } from '@/lib/search'
import { createClient } from '@/lib/supabase/client'
import { captureLocation } from '@/lib/time'

// A walk's status chip: icon and word, never colour alone. Shared with the editor.
export function WalkStatusChip({ status, className }: { status: string; className?: string }) {
  const tone = walkTone(status)
  const Icon = tone === 'done' ? CheckCircle2 : tone === 'review' ? Eye : CircleDot
  return <StatusChip tone={tone} icon={<Icon aria-hidden />} className={className}>{walkStatusMeta(status).label}</StatusChip>
}

// The office list sits in StudioPage (the page file); the field list is a phone page with a LargeTitle.
export function JobWalkList({ basePath }: { basePath: '/walks' | '/field/walks' }) {
  const phone = basePath === '/field/walks'
  const router = useRouter()
  const queryClient = useQueryClient()
  const [creating, setCreating] = useState(false)
  const [q, setQ] = useState('')
  const [title, setTitle] = useState('')
  const [customerName, setCustomerName] = useState('')
  const [siteAddress, setSiteAddress] = useState('')
  const [siteContact, setSiteContact] = useState('')
  const [who, setWho] = useState<string[]>([])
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
      const walk = await createJobWalk(createClient(), {
        title: title.trim() || `${customerName.trim() || 'Site'} Walk`,
        customer_id: place.customerId,
        property_id: place.propertyId,
        customer_name: customerName,
        site_address: siteAddress,
        site_contact: siteContact,
        lat: geo.lat,
        lng: geo.lng,
      })
      // The walk is made first; if adding people fails it still opens, where they can be added again.
      const assigned = await addWalkAssignees(createClient(), walk.id, who).then(() => true, () => false)
      return { ...walk, assigned }
    },
    onSuccess: (walk) => {
      queryClient.invalidateQueries({ queryKey: jobWalksKey })
      if (walk.assigned) toast.success('Job walk started')
      else toast.error('Job walk started, but the people weren’t assigned. Add them on the walk.')
      router.push(`${basePath}/${walk.id}`)
    },
    onError: () => toast.error('Couldn’t create job walk'),
  })

  const shown = (load.data ?? []).filter((w) => matchesAll([w.title, w.customer_name, w.site_address], q))

  const newButton = (
    <Button className="h-11 max-sm:text-base" onClick={() => setCreating((c) => !c)}>
      <Plus className="mr-1.5 h-4 w-4" />
      New Job Walk
    </Button>
  )

  return (
    <div className="flex flex-col gap-4">
      {phone
        ? <LargeTitle title="Job walks" actions={newButton} />
        : <PageHead eyebrow="Walk a site, then quote it" title="Job walks" actions={newButton} />}

      <Input type="search" aria-label="Search job walks" placeholder="Search…" className="h-9 w-full bg-surface max-lg:h-11 max-sm:text-base sm:w-64" value={q} onChange={(e) => setQ(e.target.value)} />

      {creating && (
        <StudioCard title="Start New Site Walk">
        <form
          className={`${CARD_BODY} flex flex-col gap-3`}
          onSubmit={(e) => {
            e.preventDefault()
            create.mutate()
          }}
        >
          <div className="flex flex-col gap-1">
            <span className="text-sm font-medium text-ink max-sm:text-base">Customer and site</span>
            <CustomerPicker touch value={place} refresh={basePath === '/walks'} onChange={(v) => {
              setPlace({ customerId: v.customerId, propertyId: v.propertyId })
              setCustomerName(v.customerName)
              if (v.siteAddress) setSiteAddress(v.siteAddress)
            }} />
            <p className="text-sm text-ink-muted max-sm:text-base">Not a customer yet? Leave this and type their name below.</p>
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="new-walk-who" className="text-sm font-medium text-ink max-sm:text-base">Who walks it</label>
            <WalkPeoplePicker id="new-walk-who" value={who} onToggle={(id, on) => setWho((w) => (on ? [...w.filter((x) => x !== id), id] : w.filter((x) => x !== id)))} />
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <Input
              className="h-11 bg-surface text-base"
              placeholder="Walk title (e.g. Clover Barn 2 Cameras)"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
            <Input
              className="h-11 bg-surface text-base"
              placeholder="Customer / Prospect name"
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
            />
            <Input
              className="h-11 bg-surface text-base"
              placeholder="Site address"
              value={siteAddress}
              onChange={(e) => setSiteAddress(e.target.value)}
            />
            <Input
              className="h-11 bg-surface text-base"
              placeholder="On-site contact & phone"
              value={siteContact}
              onChange={(e) => setSiteContact(e.target.value)}
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" className="h-11 max-sm:text-base" disabled={create.isPending}>
              {create.isPending ? 'Starting…' : 'Start Walk & Capture'}
            </Button>
            <Button type="button" variant="outline" className="h-11 max-sm:text-base" onClick={() => setCreating(false)}>
              Cancel
            </Button>
          </div>
        </form>
        </StudioCard>
      )}

      {load.isError ? (
        <LoadError what="job walks" onRetry={() => load.refetch()} />
      ) : (
        <StudioCard title="Job walks" count={load.data ? shown.length : undefined}>
          {load.isLoading ? <EmptyState>Loading job walks…</EmptyState>
            : (load.data ?? []).length === 0 ? (
              <EmptyState>
                No job walks yet. Tap <strong>New Job Walk</strong> when you arrive on site to collect photos, devices, and materials for a quote.
              </EmptyState>
            ) : (
              <ul className={CARD_ROWS}>
                {shown.map((w) => (
                  <li key={w.id} className={ROW_EDGE[walkTone(w.status)]}>
                    {/* The whole row is the link. */}
                    <Link href={`${basePath}/${w.id}`} className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 py-[11px] pr-4 pl-[18px] hover:bg-sunken">
                      <span className="grid size-[30px] shrink-0 place-items-center rounded-lg bg-sunken text-ink2" aria-hidden><MapPin className="size-4" /></span>
                      <span className="min-w-0 flex-1 basis-48">
                        <span className="block text-[13.5px] font-semibold break-words text-ink max-sm:text-base">{w.title}</span>
                        <span className="block text-xs break-words text-ink-muted max-sm:text-base">
                          {[w.customer_name, w.site_address].filter(Boolean).join(' · ') || 'No customer or address yet'}
                        </span>
                      </span>
                      <WalkStatusChip status={w.status} className="max-sm:h-8 max-sm:text-base" />
                      <span className="text-xs whitespace-nowrap text-ink-muted max-sm:text-base">Walk date: {w.walk_date}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
        </StudioCard>
      )}
    </div>
  )
}
