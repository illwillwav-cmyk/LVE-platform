'use client'

import { useQueryClient } from '@tanstack/react-query'
import { Camera, ImagePlus, Move, PenLine, Trash2, X } from 'lucide-react'
import { useRef, useState } from 'react'
import { toast } from 'sonner'
import { useThumbUrl } from '@/components/job/field-log'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { PhotoMarkup } from '@/components/walk/photo-markup'
import { deviceWord } from '@/lib/plan-devices'
import type { DeviceStyle, DeviceType } from '@/lib/device-types'
import { jobWalkKey, saveJobWalkPhotoMarkup, type JobWalkPhotoRow } from '@/lib/job-walks'
import { createClient } from '@/lib/supabase/client'
import { polylineLength } from '@/lib/takeoff/quantity'
import { MARK_COLORS, parseMarkup, type Mark } from '@/lib/walk-markup'
import {
  addMarkPhoto, cableFeet, coneAngle, defaultFov, defaultRange, feetOf, lensPatch, type CameraItem, type MarkPatch, type WalkMark,
} from '@/lib/walk-prints'
import { KIND_WORD } from './walk-prints-layer'

export const COLOR_NAMES = ['Red', 'Yellow', 'Green', 'Blue', 'Black']
const FIELD = 'h-11 text-base'
const BIG = 'min-h-11 max-sm:text-base'

// The selected pin, run or stroke: what it is, where, its note or question, its photos, a camera's view; every field
// saves on its own when left (one column per save, so two people on one pin keep each other's words). Read only on a
// converted walk and on the estimate's reference layer.
export function WalkMarkCard({ mark, code, walkId, ftPerPt, pageBox, cameras, photos, readOnly, onPatch, onDelete, onMove, onClose }: {
  mark: WalkMark; code: string | undefined; walkId: string; ftPerPt: number | null; pageBox: number[]
  cameras: CameraItem[]; photos: JobWalkPhotoRow[]; readOnly: boolean
  onPatch: (patch: MarkPatch) => void; onDelete?: () => void; onMove?: () => void; onClose: () => void
}) {
  const camera = mark.kind === 'device' && mark.device_type === 'camera'
  const item = cameras.find((c) => c.id === mark.item_id)
  const angle = coneAngle(mark, item?.hfov_deg, mark.device_style as DeviceStyle | null)
  const range = mark.fov_range ?? defaultRange(ftPerPt, pageBox)
  const save = <K extends keyof MarkPatch>(k: K, v: MarkPatch[K]) => { if (v !== mark[k as keyof WalkMark]) onPatch({ [k]: v } as MarkPatch) }
  const num = (t: string) => (t.trim() === '' ? null : Number(t))
  const title = mark.kind === 'device'
    ? `${code ?? 'Device'} · ${deviceWord({ device_type: mark.device_type as DeviceType, device_style: mark.device_style as DeviceStyle | null })}`
    : KIND_WORD[mark.kind]
  const feet = mark.kind === 'cable' ? cableFeet(mark.points, ftPerPt) : null
  const noteLabel = mark.kind === 'question' ? 'Question for the office' : mark.kind === 'text' ? 'Words' : 'Note'
  // Fields are keyed by their saved value so another person's change shows; while one has focus its key holds, so a
  // refetch never wipes what is being typed (the blur saves it).
  const [held, setHeld] = useState<{ id: string; k: string } | null>(null)
  const k = (id: string, v: unknown) => (held?.id === id ? held.k : `${id}:${v}`)

  return (
    <section aria-label={`${title} details`} data-testid="walk-mark-card" onFocusCapture={(e) => { const t = e.target as HTMLElement; if (t.dataset.k) setHeld({ id: t.id, k: t.dataset.k }) }}
      onBlurCapture={() => setHeld(null)} className="flex min-w-0 flex-col gap-3 rounded-xl border border-line bg-surface p-3 shadow-card">
      <div className="flex items-center gap-2">
        <h3 className="min-w-0 flex-1 truncate text-base font-semibold text-ink">{title}</h3>
        <Button type="button" variant="ghost" size="icon" className="size-11" aria-label="Close" onClick={onClose}><X /></Button>
      </div>
      {mark.kind === 'cable' && (
        <p className="text-base">{feet === null ? <span className="text-amber-700">Set the sheet&apos;s scale to measure this run ({Math.round(polylineLength(mark.points))} units).</span>
          : <><strong>{feet} ft</strong> cable run</>}</p>
      )}
      {mark.kind !== 'text' && (
        <div className="flex flex-col gap-1">
          <Label htmlFor={`loc-${mark.id}`} className="max-sm:text-base">Location</Label>
          <Input id={`loc-${mark.id}`} key={k(`loc-${mark.id}`, mark.label)} data-k={k(`loc-${mark.id}`, mark.label)} className={FIELD} defaultValue={mark.label} readOnly={readOnly} maxLength={200}
            placeholder="e.g. NE corner, 12 ft up" onBlur={(e) => save('label', e.target.value.trim())} />
        </div>
      )}
      {mark.kind !== 'cable' && mark.kind !== 'pen' && mark.kind !== 'arrow' && mark.kind !== 'cloud' && (
        <div className="flex flex-col gap-1">
          <Label htmlFor={`note-${mark.id}`} className="max-sm:text-base">{noteLabel}</Label>
          {mark.kind === 'text'
            ? <Input id={`note-${mark.id}`} key={k(`note-${mark.id}`, mark.note)} data-k={k(`note-${mark.id}`, mark.note)} className={FIELD} defaultValue={mark.note} readOnly={readOnly} maxLength={80}
                onBlur={(e) => e.target.value.trim() && save('note', e.target.value.trim())} />
            : <Textarea id={`note-${mark.id}`} key={k(`note-${mark.id}`, mark.note)} data-k={k(`note-${mark.id}`, mark.note)} rows={2} className="text-base" defaultValue={mark.note} readOnly={readOnly}
                maxLength={2000} onBlur={(e) => save('note', e.target.value.trim())} />}
        </div>
      )}
      {(mark.kind === 'pen' || mark.kind === 'arrow' || mark.kind === 'cloud' || mark.kind === 'text') && !readOnly && (
        <div role="group" aria-label="Colour" className="flex flex-wrap gap-2">
          {MARK_COLORS.map((c, i) => (
            <button key={c} type="button" aria-label={COLOR_NAMES[i]} aria-pressed={mark.color === c} onClick={() => save('color', c)}
              className="size-11 rounded-full border-2 border-line aria-pressed:ring-2 aria-pressed:ring-navy" style={{ backgroundColor: c }} />
          ))}
        </div>
      )}
      {camera && (
        <fieldset className="flex flex-col gap-2 rounded-lg border border-line p-2" disabled={readOnly}>
          <legend className="px-1 text-sm font-semibold">Camera view</legend>
          <div className="flex flex-col gap-1">
            <Label htmlFor={`item-${mark.id}`} className="max-sm:text-base">Camera model</Label>
            <select id={`item-${mark.id}`} className="h-11 rounded-md border border-line bg-surface px-2 text-base" value={mark.item_id ?? ''}
              onChange={(e) => {
                const id = e.target.value || null
                // a model with a datasheet angle replaces an angle guessed from the lens
                if (id && mark.lens_mm != null && mark.fov_angle != null && cameras.find((c) => c.id === id)?.hfov_deg) onPatch({ item_id: id, fov_angle: null })
                else save('item_id', id)
              }}>
              <option value="">Not set</option>
              {cameras.map((c) => <option key={c.id} value={c.id}>{c.name}{c.hfov_deg ? ` (${Number(c.hfov_deg)}°)` : ''}</option>)}
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor={`fov-${mark.id}`} className="max-sm:text-base">Width: {Math.round(angle)}°
              <span className="ml-1 font-normal text-ink-muted">{mark.fov_angle != null ? '(this pin)' : item?.hfov_deg ? '(from the model)' : '(camera type)'}</span>
            </Label>
            <input id={`fov-${mark.id}`} type="range" min={10} max={360} step={1} key={k(`fov-${mark.id}`, angle)} data-k={k(`fov-${mark.id}`, angle)} defaultValue={angle}
              className="h-11 w-full accent-navy" onPointerUp={(e) => save('fov_angle', Number(e.currentTarget.value))}
              onKeyUp={(e) => save('fov_angle', Number(e.currentTarget.value))} />
            {mark.fov_angle != null && (
              <Button type="button" variant="ghost" className={`${BIG} self-start`} onClick={() => onPatch({ fov_angle: null, lens_mm: null })}>
                Use {item?.hfov_deg ? 'the model' : 'the camera type'}&apos;s {Math.round(Number(item?.hfov_deg ?? defaultFov(mark.device_style as DeviceStyle | null)))}°
              </Button>
            )}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="flex flex-col gap-1">
              <Label htmlFor={`lens-${mark.id}`} className="max-sm:text-base">Lens (mm)</Label>
              <Input id={`lens-${mark.id}`} key={k(`lens-${mark.id}`, mark.lens_mm)} data-k={k(`lens-${mark.id}`, mark.lens_mm)} className={FIELD} inputMode="decimal" defaultValue={mark.lens_mm ?? ''}
                onBlur={(e) => {
                  const mm = num(e.target.value)
                  if (mm === mark.lens_mm || (mm !== null && !(mm > 0))) return
                  onPatch(lensPatch(mm, item?.hfov_deg))
                }} />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor={`mount-${mark.id}`} className="max-sm:text-base">Mount height (ft)</Label>
              <Input id={`mount-${mark.id}`} key={k(`mount-${mark.id}`, mark.mount_height_ft)} data-k={k(`mount-${mark.id}`, mark.mount_height_ft)} className={FIELD} inputMode="decimal" defaultValue={mark.mount_height_ft ?? ''}
                onBlur={(e) => { const v = num(e.target.value); if (v === null || v > 0) save('mount_height_ft', v) }} />
            </div>
          </div>
          <p className="text-base">Range: {ftPerPt ? <strong>{feetOf(range, ftPerPt)} ft</strong> : <span className="text-amber-700">set scale for distance</span>}
            {!readOnly && <span className="block text-sm text-ink-muted">Drag the round handle at the end of the view to aim it and set its reach.</span>}</p>
        </fieldset>
      )}
      <PinPhotos walkId={walkId} markId={mark.id} photos={photos} readOnly={readOnly} />
      {!readOnly && (
        <div className="flex flex-wrap gap-2">
          {onMove && <Button type="button" variant="outline" className={BIG} onClick={onMove}><Move className="mr-1 size-4" />Move</Button>}
          {onDelete && (
            <Button type="button" variant="outline" className={`${BIG} text-destructive`} onClick={() => confirm(`Delete this ${KIND_WORD[mark.kind].toLowerCase()}?`) && onDelete()}>
              <Trash2 className="mr-1 size-4" />Delete
            </Button>
          )}
        </div>
      )}
    </section>
  )
}

// A pin's photos: walk photos that name the pin. Thumbnails show the marked-up copy, with Show original; Draw opens the
// walk photo markup editor (the original stays untouched, the drawing is saved as shapes on the photo's row).
function PinPhotos({ walkId, markId, photos, readOnly }: { walkId: string; markId: string; photos: JobWalkPhotoRow[]; readOnly: boolean }) {
  const queryClient = useQueryClient()
  const camRef = useRef<HTMLInputElement>(null), libRef = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [drawing, setDrawing] = useState<{ photo: JobWalkPhotoRow; original: Blob } | null>(null)
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['walk-prints', walkId] })
    void queryClient.invalidateQueries({ queryKey: jobWalkKey(walkId) })   // the walk's photo list shows them too
  }
  async function add(files: FileList | null) {
    if (!files?.length) return
    setBusy(true)
    try {
      for (const f of Array.from(files)) await addMarkPhoto(createClient(), walkId, markId, f)
      refresh()
    } catch (e) {
      toast.error(`Couldn’t add the photo: ${(e as Error).message}`)
    } finally {
      setBusy(false)
    }
  }
  async function openDraw(photo: JobWalkPhotoRow) {
    const { data, error } = await createClient().storage.from('job-walk-photos').download(photo.original_path ?? photo.storage_path)
    if (error || !data) return void toast.error('Couldn’t open the photo')
    setDrawing({ photo, original: data })
  }
  async function saveDrawing(marked: Blob | null, marks: Mark[]) {
    if (!drawing) return
    setBusy(true)
    try {
      await saveJobWalkPhotoMarkup(createClient(), drawing.photo, marked, marks)
      setDrawing(null)
      refresh()
    } catch {
      toast.error('Couldn’t save the drawing')
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="flex flex-col gap-2">
      <span className="text-sm font-semibold">Photos{photos.length ? ` (${photos.length})` : ''}</span>
      {photos.length > 0 && (
        <ul className="grid grid-cols-2 gap-2">
          {photos.map((p) => <PinPhoto key={p.id} photo={p} readOnly={readOnly} onDraw={() => void openDraw(p)} />)}
        </ul>
      )}
      {!readOnly && (
        <div className="flex flex-wrap gap-2">
          <input ref={camRef} type="file" accept="image/*" capture="environment" className="hidden" aria-label="Take a photo for this pin"
            onChange={(e) => { void add(e.target.files); e.target.value = '' }} />
          <input ref={libRef} type="file" accept="image/*" multiple className="hidden" aria-label="Add photos from the library"
            onChange={(e) => { void add(e.target.files); e.target.value = '' }} />
          <Button type="button" variant="outline" className={BIG} disabled={busy} onClick={() => camRef.current?.click()}>
            <Camera className="mr-1 size-4" />{busy ? 'Saving…' : 'Take photo'}
          </Button>
          <Button type="button" variant="outline" className={BIG} disabled={busy} onClick={() => libRef.current?.click()}>
            <ImagePlus className="mr-1 size-4" />Library
          </Button>
        </div>
      )}
      {drawing && (
        <PhotoMarkup source={drawing.original} initial={parseMarkup(drawing.photo.markup)} saving={busy} skipLabel="Cancel"
          onSkip={() => setDrawing(null)} onSave={(marked, marks) => void saveDrawing(marked, marks)} />
      )}
    </div>
  )
}

function PinPhoto({ photo, readOnly, onDraw }: { photo: JobWalkPhotoRow; readOnly: boolean; onDraw: () => void }) {
  const [original, setOriginal] = useState(false)
  const path = original && photo.original_path ? photo.original_path : photo.storage_path
  const thumb = useThumbUrl('job-walk-photos', path, 320)
  return (
    <li className="flex min-w-0 flex-col overflow-hidden rounded-lg border border-line bg-sunken" data-photo-id={photo.id} data-marked={photo.original_path ? '' : undefined}>
      {/* eslint-disable-next-line @next/next/no-img-element -- a signed Storage link */}
      {thumb ? <img src={thumb} alt={photo.original_path && !original ? 'Pin photo, marked up' : 'Pin photo'} className="h-28 w-full object-cover" />
        : <span className="block h-28 w-full animate-pulse bg-muted" />}
      <div className="flex flex-wrap gap-1 p-1">
        {!readOnly && <Button type="button" variant="ghost" className={BIG} onClick={onDraw}><PenLine className="mr-1 size-4" />Draw</Button>}
        {photo.original_path && (
          <Button type="button" variant="ghost" className={BIG} aria-pressed={original} onClick={() => setOriginal(!original)}>
            {original ? 'Show marked' : 'Show original'}
          </Button>
        )}
      </div>
    </li>
  )
}
