'use client'

import { DeleteRecordButton } from '@/components/trash/delete-record-button'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Camera, ChevronLeft, MapPin, PenLine, Plus, Trash2, Upload } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useRef, useState } from 'react'
import { toast } from 'sonner'
import { PhotoMarkup } from '@/components/walk/photo-markup'
import { WalkStatusChip } from '@/components/walk/job-walk-list'
import { WalkBooking } from '@/components/walk/walk-booking'
import { LiveInput, LiveTextarea } from '@/components/walk/live-field'
import { useWalkLive } from '@/components/walk/use-walk-live'
import { WalkPrints } from '@/components/walk/walk-prints'
import { CustomerPicker } from '@/components/customer-picker'
import { FlowBar } from '@/components/flow-bar'
import { useThumbUrl } from '@/components/job/field-log'
import { LoadError } from '@/components/load-error'
import { LargeTitle } from '@/components/tech/ui/large-title'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { CARD, CARD_BAR, CARD_BODY, CARD_FRAME, CARD_HEAD, PageHead, StudioCard } from '@/components/ui/studio-page'
import { walkFlow } from '@/lib/flow'
import { crewCatalogKey, fetchCrewCatalogItems } from '@/lib/inventory'
import {
  addJobWalkItem, convertJobWalkToEstimate, copyWalkPhotosToSite, deleteJobWalk, deleteJobWalkItem, deleteJobWalkPhoto,
  fetchJobWalkDetail, jobWalkKey, jobWalksKey, saveJobWalkPhotoMarkup, updateJobWalk, updateJobWalkItem, uploadJobWalkPhoto,
  WALK_CATEGORIES, WALK_STATUSES,
  type JobWalkDetail, type JobWalkItemRow, type JobWalkPhotoRow, type WalkItemCategory, type WalkStatus,
} from '@/lib/job-walks'
import { parseMarkup, type Mark } from '@/lib/walk-markup'
import { changedFields, walkItemFields, type WalkItemForm } from '@/lib/walk-live'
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
  // '/my/walks' is the tech app: only a walk assigned to them (RLS), with no booking, assigning, convert, delete or
  // customer picker (a tech reads no customers), and status only Walking site / Ready to quote.
  basePath: '/walks' | '/field/walks' | '/my/walks'
  canConvert: boolean
}) {
  const tech = basePath === '/my/walks'
  const router = useRouter()
  const queryClient = useQueryClient()
  const cameraInputRef = useRef<HTMLInputElement>(null)
  const galleryInputRef = useRef<HTMLInputElement>(null)

  const [photoLocation, setPhotoLocation] = useState('')
  const [photoCaption, setPhotoCaption] = useState('')
  // A photo just taken or picked waits here for Mark up (or Skip); a saved one being marked up again holds its original.
  const [pendingPhoto, setPendingPhoto] = useState<File | null>(null)
  const [remarking, setRemarking] = useState<{ photo: JobWalkPhotoRow; original: Blob } | null>(null)
  const [showOriginal, setShowOriginal] = useState<Set<string>>(new Set())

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
  const [editingId, setEditingId] = useState<string | null>(null)
  // The item's fields when its edit began: a save sends only what changed since, so others' changes to it survive.
  const [editingBase, setEditingBase] = useState<ReturnType<typeof walkItemFields> | null>(null)
  const formRef = useRef<HTMLDivElement>(null)
  const descriptionRef = useRef<HTMLInputElement>(null)

  const load = useQuery({
    queryKey: jobWalkKey(walkId),
    queryFn: () => fetchJobWalkDetail(createClient(), walkId),
    // No row (gone, or not assigned to me): say so at once instead of retrying.
    retry: (n, e) => (e as { code?: string }).code !== 'PGRST116' && n < 3,
    refetchOnWindowFocus: 'always',
  })
  useWalkLive(walkId)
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

  // Only the fields given are sent, so two people editing different fields never overwrite each other.
  const patchWalk = useMutation({
    mutationFn: (patch: Parameters<typeof updateJobWalk>[2]) => updateJobWalk(createClient(), walkId, patch),
    onSuccess: (row) => {
      queryClient.setQueryData<JobWalkDetail>(jobWalkKey(walkId), (d) => d && { ...d, walk: row })
      invalidate()
    },
    onError: () => toast.error('Couldn’t save walk details'),
  })

  // One form adds an item or, with editingId set, saves changes to one; resetForm empties it either way.
  function resetForm() {
    setEditingId(null)
    setEditingBase(null)
    setSelectedItemId(null)
    setCatalogSearch('')
    setDescription('')
    setManufacturer('')
    setPartNumber('')
    setUnit('ea')
    setLocationLabel('')
    setQuantity('1')
    setCableRunFt('')
    setMountNotes('')
    setEstHours('')
  }

  const itemForm = (item: JobWalkItemRow): WalkItemForm => ({
    itemId: item.item_id, category: item.category as WalkItemCategory, locationLabel: item.location_label, description: item.description,
    manufacturer: item.manufacturer, partNumber: item.part_number, unit: item.unit || 'ea', quantity: String(Number(item.quantity)),
    cableRunFt: item.cable_run_ft != null ? String(Number(item.cable_run_ft)) : '', mountNotes: item.mount_notes,
    estHours: Number(item.est_hours) ? String(Number(item.est_hours)) : '',
  })

  function editItem(item: JobWalkItemRow) {
    const f = itemForm(item)
    setEditingId(item.id)
    setEditingBase(walkItemFields(f))
    setCategory(f.category)
    setSelectedItemId(f.itemId)
    setCatalogSearch('')
    setDescription(f.description)
    setManufacturer(f.manufacturer)
    setPartNumber(f.partNumber)
    setUnit(f.unit)
    setLocationLabel(f.locationLabel)
    setQuantity(f.quantity)
    setCableRunFt(f.cableRunFt)
    setMountNotes(f.mountNotes)
    setEstHours(f.estHours)
    formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }

  function startNewItem() {
    setSelectedItemId(null)
    setCatalogSearch('')
    descriptionRef.current?.focus()
  }

  const addItem = useMutation({
    mutationFn: () => {
      if (!description.trim()) throw new Error('Enter a device or material description')
      const fields = walkItemFields({
        itemId: selectedItemId, category, locationLabel, description, manufacturer, partNumber, unit, quantity, cableRunFt, mountNotes, estHours,
      })
      if (!editingId) return addJobWalkItem(createClient(), { ...fields, walk_id: walkId, sort_order: (load.data?.items.length ?? 0) + 1 })
      const patch = editingBase ? changedFields(editingBase, fields) : fields
      return Object.keys(patch).length ? updateJobWalkItem(createClient(), editingId, patch) : Promise.resolve(null)
    },
    onSuccess: () => {
      invalidate()
      toast.success(editingId ? 'Item saved' : 'Added to job walk')
      resetForm()
    },
    onError: (e: Error & { code?: string }) => {
      // Removed by someone else while being edited here: what was typed stays, and saves as a new item.
      if (editingId && e.code === 'PGRST116') {
        setEditingId(null)
        setEditingBase(null)
        return void toast.error('Someone removed this item. Add to Walk saves what you typed as a new one.')
      }
      toast.error(e.message || 'Couldn’t save item')
    },
  })

  const removeItem = useMutation({
    mutationFn: (id: string) => deleteJobWalkItem(createClient(), id),
    onSuccess: (_, id) => {
      invalidate()
      if (id === editingId) resetForm()
    },
    onError: () => toast.error('Couldn’t remove item'),
  })

  const uploadPhoto = useMutation({
    mutationFn: ({ file, markup }: { file: File; markup?: { marked: Blob; marks: Mark[] } }) =>
      uploadJobWalkPhoto(createClient(), walkId, file, photoLocation, photoCaption, markup),
    onSuccess: () => {
      invalidate()
      setPendingPhoto(null)
      setPhotoCaption('')
      toast.success('Photo saved to job walk')
    },
    onError: () => toast.error('Couldn’t upload photo'),
  })

  const saveMarkup = useMutation({
    mutationFn: ({ photo, marked, marks }: { photo: JobWalkPhotoRow; marked: Blob | null; marks: Mark[] }) =>
      saveJobWalkPhotoMarkup(createClient(), photo, marked, marks),
    onSuccess: () => {
      invalidate()
      setRemarking(null)
      toast.success('Markup saved')
    },
    onError: () => toast.error('Couldn’t save the markup'),
  })

  async function openMarkup(photo: JobWalkPhotoRow) {
    const { data, error } = await createClient().storage.from('job-walk-photos').download(photo.original_path ?? photo.storage_path)
    if (error || !data) return void toast.error('Couldn’t open the photo')
    setRemarking({ photo, original: data })
  }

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
  if (!load.data) return <p className={`${CARD} text-sm text-ink-muted max-sm:text-base`}>Loading job walk…</p>

  const { walk, items, photos } = load.data
  const phone = basePath !== '/walks'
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

  const actions = (
    <div className="flex flex-wrap items-center gap-2">
      <WalkStatusChip status={walk.status} className="max-sm:h-8 max-sm:text-base" />
      {/* the office app moves it to the Trash (restorable); supervisors in the field app still delete it outright */}
      {basePath === '/walks' && <DeleteRecordButton kind="walk" id={walk.id} name={walk.title || 'this job walk'} className="max-lg:min-h-11!" />}
      {!tech && basePath !== '/walks' && <Button
        size="sm"
        variant="ghost"
        className="max-lg:min-h-11! max-sm:text-base"
        disabled={removeWalk.isPending}
        onClick={() => confirm('Delete this job walk and all its photos/items?') && removeWalk.mutate()}
      >
        Delete
      </Button>}
    </div>
  )
  // The field page is a phone page (LargeTitle); the office page sits in StudioPage with the Studio page head.
  const head = phone ? (
    <LargeTitle back={tech ? { href: '/my', label: 'Today' } : { href: basePath, label: 'Job walks' }} title={walk.title} actions={actions} />
  ) : (
    <PageHead
      eyebrow={<Link href={basePath} className="-ml-1 inline-flex items-center gap-0.5 rounded-md px-1 text-ink2 hover:text-ink max-lg:min-h-11! pointer-coarse:min-h-11!"><ChevronLeft className="size-3.5" aria-hidden />All Job Walks</Link>}
      title={walk.title}
      actions={actions}
    />
  )

  return (
    <div className="flex flex-col gap-5">
      {head}
      {!tech && <FlowBar
        flow={flow}
        busy={convert.isPending}
        onAction={(action) => {
          if (action === 'convert') convert.mutate()
        }}
      />}

      {/* Site Info Card */}
      <StudioCard title="Walk details">
        <div className={`${CARD_BODY} flex flex-col gap-3`}>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-1">
            <Label className="max-sm:text-base" htmlFor="walk-title">Walk Title</Label>
            <LiveInput
              id="walk-title"
              className="h-11 text-base font-medium"
              value={walk.title}
              onSave={(v) => patchWalk.mutateAsync({ title: v })}
            />
          </div>
          <div className="flex flex-col gap-1">
            <Label className="max-sm:text-base" htmlFor="walk-status">Status</Label>
            <select
              id="walk-status"
              className="h-11 rounded-md border border-line bg-surface px-3 text-base"
              value={walk.status}
              disabled={tech && walk.status === 'converted'}
              onChange={(e) => patchWalk.mutate({ status: e.target.value as WalkStatus })}
            >
              {WALK_STATUSES.filter((s) => !tech || s.value !== 'converted' || walk.status === 'converted').map((s) => (
                <option key={s.value} value={s.value}>{s.label}</option>
              ))}
            </select>
          </div>
          {!tech && <div className="flex flex-col gap-1 sm:col-span-2">
            <span className="text-sm font-medium max-sm:text-base">Customer and site</span>
            <CustomerPicker touch value={{ customerId: walk.customer_id, propertyId: walk.property_id }} refresh={basePath === '/walks'}
              onChange={(v) => patchWalk.mutate({ customer_id: v.customerId, property_id: v.propertyId, customer_name: v.customerName,
                ...(v.siteAddress ? { site_address: v.siteAddress } : {}) })} />
          </div>}
          <div className="flex flex-col gap-1">
            <Label className="max-sm:text-base" htmlFor="walk-customer">Customer / Prospect</Label>
            <LiveInput
              id="walk-customer"
              className="h-11 text-base"
              value={walk.customer_name}
              onSave={(v) => patchWalk.mutateAsync({ customer_name: v })}
            />
          </div>
          <div className="flex flex-col gap-1">
            <Label className="max-sm:text-base" htmlFor="walk-contact">Site Contact &amp; Phone</Label>
            <LiveInput
              id="walk-contact"
              className="h-11 text-base"
              value={walk.site_contact}
              onSave={(v) => patchWalk.mutateAsync({ site_contact: v })}
            />
          </div>
          <div className="flex flex-col gap-1 sm:col-span-2">
            <div className="flex items-center justify-between gap-2">
              <Label className="max-sm:text-base" htmlFor="walk-addr">Site Address</Label>
              <div className="flex items-center gap-2">
                {gpsUrl && (
                  <a href={gpsUrl} target="_blank" rel="noreferrer" className="inline-flex items-center text-xs text-navy underline max-lg:min-h-11! max-sm:text-base">
                    View GPS pin
                  </a>
                )}
                <Button type="button" size="sm" variant="outline" className="max-lg:min-h-11! max-sm:text-base" onClick={pinCurrentGps}>
                  <MapPin className="mr-1 h-3.5 w-3.5" />
                  Pin GPS
                </Button>
              </div>
            </div>
            <LiveInput
              id="walk-addr"
              className="h-11 text-base"
              value={walk.site_address}
              onSave={(v) => patchWalk.mutateAsync({ site_address: v })}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-1">
            <Label className="max-sm:text-base" htmlFor="walk-scope">Scope of Work Notes</Label>
            <LiveTextarea
              id="walk-scope"
              rows={3}
              value={walk.scope_notes}
              placeholder="Camera views requested, door hardware, head-end rack location, VMS details..."
              onSave={(v) => patchWalk.mutateAsync({ scope_notes: v })}
            />
          </div>
          <div className="flex flex-col gap-1">
            <Label className="max-sm:text-base" htmlFor="walk-cond">Site Conditions / Access / Lift</Label>
            <LiveTextarea
              id="walk-cond"
              rows={3}
              value={walk.site_conditions}
              placeholder="Ceiling height, scissor lift needed, plenum vs non-plenum, existing conduit, hours of access..."
              onSave={(v) => patchWalk.mutateAsync({ site_conditions: v })}
            />
          </div>
        </div>
      </div>
      </StudioCard>

      {!tech && <WalkBooking key={`${walk.visit_starts_at}-${walk.visit_ends_at}`} walk={walk} assigneeIds={load.data.assigneeIds ?? []} onSaved={invalidate} />}

      {/* the database's rule (walk_open): once made into an estimate, even if the status is set back by hand */}
      <WalkPrints walkId={walkId} readOnly={walk.status === 'converted' || !!walk.converted_estimate_id} />

      {/* Camera & Site Photos Section */}
      {/* CARD_FRAME, not StudioCard: the region keeps its own name while the title carries the count. */}
      <section className={CARD_FRAME} aria-label="Site photos">
        <div className={`${CARD_BAR} flex-wrap justify-between`}>
          <h2 className={CARD_HEAD}>Site Photos ({photos.length})</h2>
          <div className="flex flex-wrap gap-2">
            <input
              ref={cameraInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0]
                if (file) setPendingPhoto(file)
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
                if (file) setPendingPhoto(file)
                e.target.value = ''
              }}
            />
            <Button type="button" className="h-11 max-sm:text-base" disabled={uploadPhoto.isPending} onClick={() => cameraInputRef.current?.click()}>
              <Camera className="mr-1.5 h-4 w-4" />
              {uploadPhoto.isPending ? 'Uploading…' : 'Take Photo'}
            </Button>
            <Button type="button" variant="outline" className="h-11 max-sm:text-base" disabled={uploadPhoto.isPending} onClick={() => galleryInputRef.current?.click()}>
              <Upload className="mr-1.5 h-4 w-4" />
              Upload
            </Button>
          </div>
        </div>
        <div className={`${CARD_BODY} flex flex-col gap-3`}>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <Input
            className="h-10 text-sm max-lg:h-11 max-sm:text-base"
            placeholder="Location tag (e.g. Barn 1 West Breezeway, IDF Rack)"
            value={photoLocation}
            onChange={(e) => setPhotoLocation(e.target.value)}
          />
          <Input
            className="h-10 text-sm max-lg:h-11 max-sm:text-base"
            placeholder="Photo caption / note (optional)"
            value={photoCaption}
            onChange={(e) => setPhotoCaption(e.target.value)}
          />
        </div>

        {photos.length > 0 && (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
            {photos.map((p) => {
              const original = showOriginal.has(p.id) && p.originalUrl
              const url = original ? p.originalUrl : p.url
              const path = original ? p.original_path! : p.storage_path
              return (
              <div key={p.id} className="flex min-w-0 flex-col overflow-hidden rounded-lg border border-line bg-sunken">
                {url ? (
                  <a href={url} target="_blank" rel="noreferrer">
                    <WalkPhotoImg key={path} url={url} storagePath={path} alt={p.caption || p.file_name} />
                  </a>
                ) : (
                  <div className="flex h-36 items-center justify-center text-xs text-ink-muted max-sm:text-base">No preview</div>
                )}
                <div className="flex flex-wrap gap-1 px-2 pt-2">
                  <Button type="button" size="sm" variant="outline" className="h-8 max-lg:h-11 max-sm:text-base" onClick={() => openMarkup(p)}>
                    <PenLine className="mr-1 h-3.5 w-3.5" />Mark up
                  </Button>
                  {p.original_path && (
                    <Button type="button" size="sm" variant="ghost" className="h-8 max-lg:h-11 max-sm:text-base" aria-pressed={!original}
                      onClick={() => setShowOriginal((s) => { const n = new Set(s); if (n.has(p.id)) n.delete(p.id); else n.add(p.id); return n })}>
                      {original ? 'Original' : 'Marked'}
                    </Button>
                  )}
                </div>
                <div className="flex items-start justify-between gap-1 p-2 text-xs max-sm:text-base">
                  <div className="min-w-0">
                    {p.location_label && <div className="truncate font-semibold">{p.location_label}</div>}
                    {p.caption && <div className="line-clamp-2 text-ink-muted">{p.caption}</div>}
                  </div>
                  <button
                    type="button"
                    aria-label="Delete photo"
                    className="inline-flex shrink-0 items-center justify-center rounded-md p-1 text-ink-muted hover:text-destructive max-lg:size-11"
                    onClick={() => confirm('Delete this photo?') && removePhoto.mutate(p)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
              )
            })}
          </div>
        )}
        {pendingPhoto && (
          <PhotoMarkup source={pendingPhoto} initial={[]} saving={uploadPhoto.isPending}
            onSkip={() => uploadPhoto.mutate({ file: pendingPhoto })}
            onDiscard={() => setPendingPhoto(null)}
            onSave={(marked, marks) => uploadPhoto.mutate({ file: pendingPhoto, markup: marked ? { marked, marks } : undefined })} />
        )}
        {remarking && (
          <PhotoMarkup source={remarking.original} initial={parseMarkup(remarking.photo.markup)} saving={saveMarkup.isPending}
            skipLabel="Cancel" onSkip={() => setRemarking(null)}
            onSave={(marked, marks) => saveMarkup.mutate({ photo: remarking.photo, marked, marks })} />
        )}
      </div>
      </section>

      {/* Devices & Materials Capture Section */}
      <section className={CARD_FRAME} aria-label="Devices and materials">
        <div className={CARD_BAR}><h2 className={CARD_HEAD}>Devices &amp; Materials Collected ({items.length})</h2></div>
        <div className={`${CARD_BODY} flex flex-col gap-3`}>

        <div ref={formRef} className="flex flex-col gap-2.5 rounded-lg border border-line bg-sunken p-3" aria-label={editingId ? 'Edit walk item' : 'Add walk item'}>
          {editingId && <p className="text-sm font-semibold max-sm:text-base">Editing an item</p>}
          <div className="flex flex-wrap gap-1.5">
            {WALK_CATEGORIES.map((c) => (
              <Button
                key={c.value}
                type="button"
                size="sm"
                variant={category === c.value ? 'default' : 'outline'}
                aria-pressed={category === c.value}
                className="max-lg:min-h-11! max-sm:text-base"
                onClick={() => setCategory(c.value)}
              >
                {c.label}
              </Button>
            ))}
          </div>

          <div className="relative">
            <Input
              className="h-11 bg-surface text-base"
              placeholder="Search LVE catalog (e.g. ANV-L7012R, EMT, Cat6)"
              value={catalogSearch}
              onChange={(e) => setCatalogSearch(e.target.value)}
            />
            {matches.length > 0 && (
              <ul className="mt-1 max-h-48 overflow-y-auto rounded-md border border-line bg-surface shadow-card">
                {matches.map((m) => (
                  <li key={m.id} className="border-b last:border-b-0">
                    <button
                      type="button"
                      className="flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-sunken max-lg:min-h-11! max-sm:text-base"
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
                      <span className="ml-2 font-mono text-xs text-ink-muted max-sm:text-base">{m.part_number || m.manufacturer}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 text-sm">
            {selectedItemId ? (
              <>
                <Badge variant="outline" className="max-sm:text-base">From catalog</Badge>
                <Button type="button" size="sm" variant="ghost" className="max-lg:min-h-11! max-sm:text-base" onClick={startNewItem}>Use as a new item instead</Button>
              </>
            ) : (
              <Button type="button" size="sm" variant="outline" className="h-9 max-lg:h-11 max-sm:text-base" onClick={startNewItem}>
                <Plus className="mr-1 h-3.5 w-3.5" />Not in catalog? Add a new item
              </Button>
            )}
          </div>

          {!selectedItemId && (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <Input className="h-11 bg-surface text-base" placeholder="Maker (e.g. Hanwha)" aria-label="Maker"
                value={manufacturer} onChange={(e) => setManufacturer(e.target.value)} />
              <Input className="h-11 bg-surface text-base" placeholder="Part number" aria-label="Part number"
                value={partNumber} onChange={(e) => setPartNumber(e.target.value)} />
              <Input className="h-11 bg-surface text-base" placeholder="Unit (ea, ft, box)" aria-label="Unit"
                value={unit} onChange={(e) => setUnit(e.target.value)} />
            </div>
          )}

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <Input
              ref={descriptionRef}
              aria-label="Description"
              className="h-11 bg-surface text-base sm:col-span-2"
              placeholder="Device / Material description *"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
            <Input
              className="h-11 bg-surface text-base"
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
              className="h-11 bg-surface text-base"
              placeholder="Qty"
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
            />
            <Input
              type="number"
              step="any"
              min="0"
              className="h-11 bg-surface text-base"
              placeholder="Cable run (ft)"
              value={cableRunFt}
              onChange={(e) => setCableRunFt(e.target.value)}
            />
            <Input
              type="number"
              step="0.25"
              min="0"
              className="h-11 bg-surface text-base"
              placeholder="Est. hrs/unit"
              value={estHours}
              onChange={(e) => setEstHours(e.target.value)}
            />
            <Input
              className="h-11 bg-surface text-base"
              placeholder="Mount / Notes"
              value={mountNotes}
              onChange={(e) => setMountNotes(e.target.value)}
            />
          </div>

          <div className="flex flex-wrap gap-2">
            <Button type="button" className="h-11 max-sm:text-base" disabled={addItem.isPending} onClick={() => addItem.mutate()}>
              {!editingId && <Plus className="mr-1.5 h-4 w-4" />}
              {addItem.isPending ? 'Saving…' : editingId ? 'Save changes' : 'Add to Walk'}
            </Button>
            {editingId && <Button type="button" variant="outline" className="h-11 max-sm:text-base" onClick={resetForm}>Cancel</Button>}
          </div>
        </div>

        {items.length > 0 && (
          <ul className="-mx-4 -mb-3.5 flex flex-col divide-y divide-line2 border-t border-line2">
            {items.map((item) => (
              <li key={item.id} className="flex items-start justify-between gap-3 py-3 pr-4 pl-[18px] text-sm max-sm:text-base">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="outline" className="capitalize max-sm:text-base">{item.category}</Badge>
                    {!item.item_id && <Badge className="bg-status-prog-50 text-status-prog-ink max-sm:text-base" title="Not in the catalog yet">New</Badge>}
                    <span className="font-semibold break-words">{item.description}</span>
                    <span className="font-mono text-xs text-ink-muted max-sm:text-base">× {Number(item.quantity)} {item.unit}</span>
                  </div>
                  <div className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-ink-muted max-sm:text-base">
                    {item.location_label && <span>Location: {item.location_label}</span>}
                    {item.part_number && <span className="font-mono">{item.part_number}</span>}
                    {item.cable_run_ft != null && Number(item.cable_run_ft) > 0 && <span>Cable: {Number(item.cable_run_ft)} ft</span>}
                    {Number(item.est_hours) > 0 && <span>Est: {Number(item.est_hours)} h/ea</span>}
                    {item.mount_notes && <span>Notes: {item.mount_notes}</span>}
                  </div>
                </div>
                <div className="flex shrink-0">
                <Button type="button" size="sm" variant="ghost" className="max-lg:min-h-11! max-sm:text-base" aria-label={`Edit ${item.description}`} onClick={() => editItem(item)}>
                  Edit
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  aria-label="Remove walk item"
                  className="max-lg:size-11"
                  onClick={() => removeItem.mutate(item.id)}
                >
                  <Trash2 className="h-4 w-4 text-ink-muted" />
                </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
      </section>
    </div>
  )
}
