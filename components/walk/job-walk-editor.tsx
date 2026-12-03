'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Camera, MapPin, Plus, Trash2, Upload } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useRef, useState } from 'react'
import { toast } from 'sonner'
import { WalkBooking } from '@/components/walk/walk-booking'
import { CustomerPicker } from '@/components/customer-picker'
import { FlowBar } from '@/components/flow-bar'
import { useThumbUrl } from '@/components/job/field-log'
import { LoadError } from '@/components/load-error'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { walkFlow } from '@/lib/flow'
import { crewCatalogKey, fetchCrewCatalogItems } from '@/lib/inventory'
import {
  addJobWalkItem, convertJobWalkToEstimate, copyWalkPhotosToSite, deleteJobWalk, deleteJobWalkItem, deleteJobWalkPhoto,
  fetchJobWalkDetail, jobWalkKey, jobWalksKey, updateJobWalk, uploadJobWalkPhoto,
  WALK_CATEGORIES, WALK_STATUSES, walkStatusMeta,
  type WalkItemCategory, type WalkStatus,
} from '@/lib/job-walks'
import { createClient } from '@/lib/supabase/client'
import { captureLocation, mapsLink } from '@/lib/time'

function WalkPhotoImg({ url, storagePath, alt }: { url: string; storagePath: string; alt: string }) {
  const thumb = useThumbUrl('job-walk-photos', storagePath, 640)
  const [thumbFailed, setThumbFailed] = useState(false)
  const shown = !thumbFailed && thumb ? thumb : url
  if (thumb === undefined && !thumbFailed) return <span role="img" aria-label={alt} className="block h-36 w-full animate-pulse bg-muted" />
  return (
    /* eslint-disable-next-line @next/next/no-img-element -- signed storage URL */
    <img
      src={shown}
      alt={alt}
      loading="lazy"
      className="h-36 w-full object-cover"
      onError={() => {
        if (!thumbFailed && thumb) setThumbFailed(true)
      }}
    />
  )
}

export function JobWalkEditor({
  walkId,
  basePath,
  canConvert,
}: {
  walkId: string
  basePath: '/walks' | '/field/walks'
  canConvert: boolean
}) {
  const router = useRouter()
  const queryClient = useQueryClient()
  const cameraInputRef = useRef<HTMLInputElement>(null)
  const galleryInputRef = useRef<HTMLInputElement>(null)

  const [photoLocation, setPhotoLocation] = useState('')
  const [photoCaption, setPhotoCaption] = useState('')

  const [category, setCategory] = useState<WalkItemCategory>('device')
  const [catalogSearch, setCatalogSearch] = useState('')
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null)
  const [description, setDescription] = useState('')
  const [manufacturer, setManufacturer] = useState('')
  const [partNumber, setPartNumber] = useState('')
  const [unit, setUnit] = useState('ea')
  const [locationLabel, setLocationLabel] = useState('')
  const [quantity, setQuantity] = useState('1')
  const [cableRunFt, setCableRunFt] = useState('')
  const [mountNotes, setMountNotes] = useState('')
  const [estHours, setEstHours] = useState('')

  const load = useQuery({
    queryKey: jobWalkKey(walkId),
    queryFn: () => fetchJobWalkDetail(createClient(), walkId),
  })
  const catalog = useQuery({
    queryKey: crewCatalogKey,
    queryFn: () => fetchCrewCatalogItems(createClient()),
    staleTime: 5 * 60_000,
  })
  const convertedEst = useQuery({
    queryKey: ['walk-converted-estimate', load.data?.walk.converted_estimate_id],
    enabled: !!load.data?.walk.converted_estimate_id && canConvert,
    queryFn: async () => {
      const { data } = await createClient()
        .from('estimates')
        .select('estimate_number')
        .eq('id', load.data!.walk.converted_estimate_id!)
        .maybeSingle()
      return data
    },
  })

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: jobWalkKey(walkId) })
    queryClient.invalidateQueries({ queryKey: jobWalksKey })
  }

  const patchWalk = useMutation({
    mutationFn: (patch: Parameters<typeof updateJobWalk>[2]) => updateJobWalk(createClient(), walkId, patch),
    onSuccess: invalidate,
    onError: () => toast.error('Couldn’t save walk details'),
  })

  const addItem = useMutation({
    mutationFn: () => {
      if (!description.trim()) throw new Error('Enter a device or material description')
      return addJobWalkItem(createClient(), {
        walk_id: walkId,
        item_id: selectedItemId,
        category,
        location_label: locationLabel.trim(),
        description: description.trim(),
        manufacturer: manufacturer.trim(),
        part_number: partNumber.trim(),
        unit: unit.trim() || 'ea',
        quantity: Math.max(0, Number(quantity) || 1),
        cable_run_ft: cableRunFt ? Math.max(0, Number(cableRunFt) || 0) : null,
        mount_notes: mountNotes.trim(),
        est_hours: Math.max(0, Number(estHours) || 0),
        sort_order: (load.data?.items.length ?? 0) + 1,
      })
    },
    onSuccess: () => {
      invalidate()
      setSelectedItemId(null)
      setCatalogSearch('')
      setDescription('')
      setManufacturer('')
      setPartNumber('')
      setLocationLabel('')
      setQuantity('1')
      setCableRunFt('')
      setMountNotes('')
      setEstHours('')
      toast.success('Added to job walk')
    },
    onError: (e: Error) => toast.error(e.message || 'Couldn’t add item'),
  })

  const removeItem = useMutation({
    mutationFn: (id: string) => deleteJobWalkItem(createClient(), id),
    onSuccess: invalidate,
    onError: () => toast.error('Couldn’t remove item'),
  })

  const uploadPhoto = useMutation({
    mutationFn: (file: File) => uploadJobWalkPhoto(createClient(), walkId, file, photoLocation, photoCaption),
    onSuccess: () => {
      invalidate()
      setPhotoCaption('')
      toast.success('Photo saved to job walk')
    },
    onError: () => toast.error('Couldn’t upload photo'),
  })

  const removePhoto = useMutation({
    mutationFn: (p: Parameters<typeof deleteJobWalkPhoto>[1]) => deleteJobWalkPhoto(createClient(), p),
    onSuccess: invalidate,
    onError: () => toast.error('Couldn’t delete photo'),
  })

  const convert = useMutation({
    // The estimate first; then, when the walk has a site, its photos go to the site's crew files.
    mutationFn: async () => {
      const db = createClient()
      const estimateId = await convertJobWalkToEstimate(db, walkId)
      const propertyId = load.data?.walk.property_id
      const photos = propertyId ? await copyWalkPhotosToSite(db, walkId, propertyId).catch(() => ({ copied: 0, failed: ['all photos'] })) : null
      return { estimateId, photos }
    },
    onSuccess: ({ estimateId, photos }) => {
      invalidate()
      queryClient.invalidateQueries({ queryKey: ['estimates'] })
      if (!photos) toast.success('Estimate made.')
      else if (photos.failed.length) toast.warning(`Estimate made. These photos stayed on the walk: ${photos.failed.join(', ')}.`)
      else toast.success(`Estimate made. ${photos.copied} photo${photos.copied === 1 ? '' : 's'} added to the site's crew files.`)
      router.push(`/estimates/${estimateId}`)
    },
    onError: (e: Error) => toast.error(e.message || 'Couldn’t convert job walk'),
  })

  const removeWalk = useMutation({
    mutationFn: () => deleteJobWalk(createClient(), walkId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: jobWalksKey })
      toast.success('Job walk deleted')
      router.push(basePath)
    },
    onError: () => toast.error('Couldn’t delete job walk'),
  })

  async function pinCurrentGps() {
    const geo = await captureLocation(8000)
    if (geo.lat == null || geo.lng == null) {
      toast.error('Couldn’t get GPS lock — check location permissions')
      return
    }
    patchWalk.mutate({ lat: geo.lat, lng: geo.lng })
    toast.success('Site GPS pinned')
  }

  if (load.isError) return <LoadError phone what="the job walk" onRetry={() => load.refetch()} />
  if (!load.data) return <p className="text-sm text-muted-foreground">Loading job walk…</p>

  const { walk, items, photos } = load.data
  const meta = walkStatusMeta(walk.status)
  const gpsUrl = mapsLink(walk.lat, walk.lng)

  const matches = catalogSearch.trim().length >= 2
    ? (catalog.data ?? [])
        .filter((i) => `${i.name} ${i.manufacturer} ${i.part_number}`.toLowerCase().includes(catalogSearch.trim().toLowerCase()))
        .slice(0, 8)
    : []

  const flow = walkFlow(
    {
      converted_estimate_id: walk.converted_estimate_id,
      customer_id: walk.customer_id,
      estimateNumber: convertedEst.data?.estimate_number ?? null,
    },
    canConvert,
  )

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link href={basePath} className="text-sm text-muted-foreground underline">← All Job Walks</Link>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline" className={meta.tone}>{meta.label}</Badge>
          <Button
            size="sm"
            variant="ghost"
            disabled={removeWalk.isPending}
            onClick={() => confirm('Delete this job walk and all its photos/items?') && removeWalk.mutate()}
          >
            Delete
          </Button>
        </div>
      </div>
      <FlowBar
        flow={flow}
        busy={convert.isPending}
        onAction={(action) => {
          if (action === 'convert') convert.mutate()
        }}
      />

      {/* Site Info Card */}
      <section className="flex flex-col gap-3 rounded-lg border bg-card p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-1">
            <Label htmlFor="walk-title">Walk Title</Label>
            <Input
              id="walk-title"
              key={walk.title}
              className="h-11 text-base font-medium"
              defaultValue={walk.title}
              onBlur={(e) => e.target.value !== walk.title && patchWalk.mutate({ title: e.target.value })}
            />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="walk-status">Status</Label>
            <select
              id="walk-status"
              className="h-11 rounded-md border bg-background px-3 text-base"
              value={walk.status}
              onChange={(e) => patchWalk.mutate({ status: e.target.value as WalkStatus })}
            >
              {WALK_STATUSES.map((s) => (
                <option key={s.value} value={s.value}>{s.label}</option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1 sm:col-span-2">
            <span className="text-sm font-medium">Customer and site</span>
            <CustomerPicker value={{ customerId: walk.customer_id, propertyId: walk.property_id }} refresh={basePath === '/walks'}
              onChange={(v) => patchWalk.mutate({ customer_id: v.customerId, property_id: v.propertyId, customer_name: v.customerName,
                ...(v.siteAddress ? { site_address: v.siteAddress } : {}) })} />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="walk-customer">Customer / Prospect</Label>
            <Input
              id="walk-customer"
              key={walk.customer_name}
              className="h-11 text-base"
              defaultValue={walk.customer_name}
              onBlur={(e) => e.target.value !== walk.customer_name && patchWalk.mutate({ customer_name: e.target.value })}
            />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="walk-contact">Site Contact &amp; Phone</Label>
            <Input
              id="walk-contact"
              key={walk.site_contact}
              className="h-11 text-base"
              defaultValue={walk.site_contact}
              onBlur={(e) => e.target.value !== walk.site_contact && patchWalk.mutate({ site_contact: e.target.value })}
            />
          </div>
          <div className="flex flex-col gap-1 sm:col-span-2">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="walk-addr">Site Address</Label>
              <div className="flex items-center gap-2">
                {gpsUrl && (
                  <a href={gpsUrl} target="_blank" rel="noreferrer" className="text-xs text-primary underline">
                    View GPS pin
                  </a>
                )}
                <Button type="button" size="sm" variant="outline" onClick={pinCurrentGps}>
                  <MapPin className="mr-1 h-3.5 w-3.5" />
                  Pin GPS
                </Button>
              </div>
            </div>
            <Input
              id="walk-addr"
              key={walk.site_address}
              className="h-11 text-base"
              defaultValue={walk.site_address}
              onBlur={(e) => e.target.value !== walk.site_address && patchWalk.mutate({ site_address: e.target.value })}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-1">
            <Label htmlFor="walk-scope">Scope of Work Notes</Label>
            <Textarea
              id="walk-scope"
              key={walk.scope_notes}
              rows={3}
              defaultValue={walk.scope_notes}
              placeholder="Camera views requested, door hardware, head-end rack location, VMS details..."
              onBlur={(e) => e.target.value !== walk.scope_notes && patchWalk.mutate({ scope_notes: e.target.value })}
            />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="walk-cond">Site Conditions / Access / Lift</Label>
            <Textarea
              id="walk-cond"
              key={walk.site_conditions}
              rows={3}
              defaultValue={walk.site_conditions}
              placeholder="Ceiling height, scissor lift needed, plenum vs non-plenum, existing conduit, hours of access..."
              onBlur={(e) => e.target.value !== walk.site_conditions && patchWalk.mutate({ site_conditions: e.target.value })}
            />
          </div>
        </div>
      </section>

      <WalkBooking key={`${walk.visit_starts_at}-${walk.visit_ends_at}-${walk.visit_assignee_id}`} walk={walk} onSaved={invalidate} />

      {/* Camera & Site Photos Section */}
      <section className="flex flex-col gap-3 rounded-lg border bg-card p-4" aria-label="Site photos">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold">Site Photos ({photos.length})</h2>
          <div className="flex flex-wrap gap-2">
            <input
              ref={cameraInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0]
                if (file) uploadPhoto.mutate(file)
                e.target.value = ''
              }}
            />
            <input
              ref={galleryInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0]
                if (file) uploadPhoto.mutate(file)
                e.target.value = ''
              }}
            />
            <Button type="button" className="h-11" disabled={uploadPhoto.isPending} onClick={() => cameraInputRef.current?.click()}>
              <Camera className="mr-1.5 h-4 w-4" />
              {uploadPhoto.isPending ? 'Uploading…' : 'Take Photo'}
            </Button>
            <Button type="button" variant="outline" className="h-11" disabled={uploadPhoto.isPending} onClick={() => galleryInputRef.current?.click()}>
              <Upload className="mr-1.5 h-4 w-4" />
              Upload
            </Button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <Input
            className="h-10 text-sm"
            placeholder="Location tag (e.g. Barn 1 West Breezeway, IDF Rack)"
            value={photoLocation}
            onChange={(e) => setPhotoLocation(e.target.value)}
          />
          <Input
            className="h-10 text-sm"
            placeholder="Photo caption / note (optional)"
            value={photoCaption}
            onChange={(e) => setPhotoCaption(e.target.value)}
          />
        </div>

        {photos.length > 0 && (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
            {photos.map((p) => (
              <div key={p.id} className="flex flex-col overflow-hidden rounded-md border bg-muted/20">
                {p.url ? (
                  <a href={p.url} target="_blank" rel="noreferrer">
                    <WalkPhotoImg url={p.url} storagePath={p.storage_path} alt={p.caption || p.file_name} />
                  </a>
                ) : (
                  <div className="flex h-36 items-center justify-center text-xs text-muted-foreground">No preview</div>
                )}
                <div className="flex items-start justify-between gap-1 p-2 text-xs">
                  <div className="min-w-0">
                    {p.location_label && <div className="truncate font-semibold">{p.location_label}</div>}
                    {p.caption && <div className="line-clamp-2 text-muted-foreground">{p.caption}</div>}
                  </div>
                  <button
                    type="button"
                    aria-label="Delete photo"
                    className="p-1 text-muted-foreground hover:text-destructive"
                    onClick={() => confirm('Delete this photo?') && removePhoto.mutate(p)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Devices & Materials Capture Section */}
      <section className="flex flex-col gap-3 rounded-lg border bg-card p-4" aria-label="Devices and materials">
        <h2 className="text-base font-semibold">Devices &amp; Materials Collected ({items.length})</h2>

        <div className="flex flex-col gap-2.5 rounded-md border bg-muted/20 p-3">
          <div className="flex flex-wrap gap-1.5">
            {WALK_CATEGORIES.map((c) => (
              <Button
                key={c.value}
                type="button"
                size="sm"
                variant={category === c.value ? 'default' : 'outline'}
                onClick={() => setCategory(c.value)}
              >
                {c.label}
              </Button>
            ))}
          </div>

          <div className="relative">
            <Input
              className="h-11 bg-background text-base"
              placeholder="Search LVE catalog (e.g. ANV-L7012R, EMT, Cat6) or type custom below…"
              value={catalogSearch}
              onChange={(e) => setCatalogSearch(e.target.value)}
            />
            {matches.length > 0 && (
              <ul className="mt-1 max-h-48 overflow-y-auto rounded-md border bg-background shadow-sm">
                {matches.map((m) => (
                  <li key={m.id} className="border-b last:border-b-0">
                    <button
                      type="button"
                      className="flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-muted"
                      onClick={() => {
                        setSelectedItemId(m.id)
                        setDescription(m.name)
                        setManufacturer(m.manufacturer)
                        setPartNumber(m.part_number)
                        setUnit(m.unit || 'ea')
                        setCatalogSearch('')
                      }}
                    >
                      <span className="font-medium">{m.name}</span>
                      <span className="ml-2 font-mono text-xs text-muted-foreground">{m.part_number || m.manufacturer}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <Input
              className="h-11 bg-background text-base sm:col-span-2"
              placeholder="Device / Material description *"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
            <Input
              className="h-11 bg-background text-base"
              placeholder="Room / Location (e.g. North Gate)"
              value={locationLabel}
              onChange={(e) => setLocationLabel(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Input
              type="number"
              step="any"
              min="0"
              className="h-11 bg-background text-base"
              placeholder="Qty"
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
            />
            <Input
              type="number"
              step="any"
              min="0"
              className="h-11 bg-background text-base"
              placeholder="Cable run (ft)"
              value={cableRunFt}
              onChange={(e) => setCableRunFt(e.target.value)}
            />
            <Input
              type="number"
              step="0.25"
              min="0"
              className="h-11 bg-background text-base"
              placeholder="Est. hrs/unit"
              value={estHours}
              onChange={(e) => setEstHours(e.target.value)}
            />
            <Input
              className="h-11 bg-background text-base"
              placeholder="Mount / Notes"
              value={mountNotes}
              onChange={(e) => setMountNotes(e.target.value)}
            />
          </div>

          <Button type="button" className="h-11 self-start" disabled={addItem.isPending} onClick={() => addItem.mutate()}>
            <Plus className="mr-1.5 h-4 w-4" />
            {addItem.isPending ? 'Adding…' : 'Add to Walk'}
          </Button>
        </div>

        {items.length > 0 && (
          <ul className="flex flex-col divide-y rounded-md border">
            {items.map((item) => (
              <li key={item.id} className="flex items-start justify-between gap-3 p-3 text-sm">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="outline" className="capitalize">{item.category}</Badge>
                    <span className="font-semibold break-words">{item.description}</span>
                    <span className="font-mono text-xs text-muted-foreground">× {Number(item.quantity)} {item.unit}</span>
                  </div>
                  <div className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
                    {item.location_label && <span>Location: {item.location_label}</span>}
                    {item.part_number && <span className="font-mono">{item.part_number}</span>}
                    {item.cable_run_ft != null && Number(item.cable_run_ft) > 0 && <span>Cable: {Number(item.cable_run_ft)} ft</span>}
                    {Number(item.est_hours) > 0 && <span>Est: {Number(item.est_hours)} h/ea</span>}
                    {item.mount_notes && <span>Notes: {item.mount_notes}</span>}
                  </div>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  aria-label="Remove walk item"
                  onClick={() => removeItem.mutate(item.id)}
                >
                  <Trash2 className="h-4 w-4 text-muted-foreground" />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
