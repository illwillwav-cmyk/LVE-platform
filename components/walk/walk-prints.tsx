'use client'

import { useQuery, useQueryClient } from '@tanstack/react-query'
import { cn } from 'cn'
import {
  ArrowUpRight, Camera, Cctv, Cloud, Hand, MessageCircleQuestion, PenLine, Spline, StickyNote, Trash2, Type, Undo2,
} from 'lucide-react'
import { useCallback, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { DeviceOptions, hasStyles } from '@/components/plans/device-layer'
import { PdfImport, type StoreSheet } from '@/components/takeoff/pdf-import'
import { ScaleDialog, scaleLabel } from '@/components/takeoff/scale-dialog'
import { SheetViewer } from '@/components/takeoff/sheet-viewer'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { CARD_BAR, CARD_BODY, CARD_FRAME, CARD_HEAD } from '@/components/ui/studio-page'
import type { Json } from '@/lib/database.types'
import type { DeviceStyle, DeviceType } from '@/lib/device-types'
import { createClient } from '@/lib/supabase/client'
import type { Pt, Rotation } from '@/lib/takeoff/geometry'
import { pageDrawer, storeTiles } from '@/lib/takeoff/import'
import { useWalkPrintsLive } from './use-walk-prints-live'
import { geomOf, importPlan, type SheetImages } from '@/lib/takeoff/render-plan'
import { imageSigner, removeImages, sheetPaths } from '@/lib/takeoff/sheet-images'
import { MARK_COLORS } from '@/lib/walk-markup'
import {
  addMark, cableFeet, cameraItemsKey, deleteMark, deletePrint, deviceCodes, fetchCameraItems, fetchWalkPrints, imagePage, LIVE,
  patchMark, patchPrint, thinPoints, walkPrintsKey, walkTilePrefix, type MarkPatch, type NewMark, type WalkMark,
  type WalkPrintsData,
} from '@/lib/walk-prints'
import { COLOR_NAMES, WalkMarkCard } from './walk-mark-card'
import { WalkPrintsLayer, type Draft } from './walk-prints-layer'

type Tool = 'move' | 'device' | 'note' | 'question' | 'photo' | 'text' | 'cable' | 'pen' | 'arrow' | 'cloud'
const TOOLS: { id: Tool; label: string; icon: typeof Hand }[] = [
  { id: 'move', label: 'Move', icon: Hand }, { id: 'device', label: 'Device', icon: Cctv }, { id: 'note', label: 'Note', icon: StickyNote },
  { id: 'question', label: 'Question', icon: MessageCircleQuestion }, { id: 'photo', label: 'Photo', icon: Camera },
  { id: 'cable', label: 'Cable', icon: Spline }, { id: 'pen', label: 'Pen', icon: PenLine }, { id: 'arrow', label: 'Arrow', icon: ArrowUpRight },
  { id: 'cloud', label: 'Cloud', icon: Cloud }, { id: 'text', label: 'Text', icon: Type },
]
const DRAWN: Tool[] = ['pen', 'arrow', 'cloud']
const BTN = 'min-h-11 min-w-11 max-sm:text-base'

// A job walk's prints: upload (the office before the walk, the walker on site: a PDF or a photo of a print), then pins,
// cable runs and markup on them. Every mark is its own row and every field its own save; the walk's people see each
// other's work every few seconds. Read only once the walk is an estimate.
// A 48 MP phone photo is ~190 MB as a bitmap: keep a copy no larger than PHOTO_MAX_SIDE on its long side.
const PHOTO_MAX_SIDE = 4096
async function decodeCapped(file: File): Promise<ImageBitmap> {
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.src = url
    await new Promise((ok, fail) => { img.onload = ok; img.onerror = () => fail(new Error('That file is not a photo this browser can read')) })
    // The <img> is already turned upright from the photo's EXIF; drawing it smaller keeps only the capped copy.
    const k = Math.min(1, PHOTO_MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight))
    const c = Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(img.naturalWidth * k)), height: Math.max(1, Math.round(img.naturalHeight * k)) })
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
    try { return await createImageBitmap(c) } finally { c.width = c.height = 0 }
  } finally { URL.revokeObjectURL(url) }
}

export function WalkPrints({ walkId, readOnly }: { walkId: string; readOnly: boolean }) {
  const queryClient = useQueryClient()
  const key = walkPrintsKey(walkId), prefix = walkTilePrefix(walkId)
  const load = useQuery({ queryKey: key, queryFn: () => fetchWalkPrints(createClient(), walkId), ...LIVE })
  useWalkPrintsLive(walkId)
  const cameras = useQuery({ queryKey: cameraItemsKey, queryFn: () => fetchCameraItems(createClient()), staleTime: 5 * 60_000 })
  const signer = useMemo(() => imageSigner(createClient(), prefix), [prefix])
  const [chosen, setChosen] = useState<string | null>(null)
  const prints = load.data?.prints ?? []
  const print = prints.find((p) => p.id === chosen) ?? prints[0] ?? null
  const printId = print?.id
  const imageUrl = useCallback((level: number, col: number, row: number, fresh?: boolean) => signer(printId!, level, col, row, fresh), [signer, printId])

  const [tool, setTool] = useState<Tool>('move')
  const [color, setColor] = useState<string>(MARK_COLORS[0])
  const [words, setWords] = useState('')
  const [device, setDevice] = useState<{ type: DeviceType; style: DeviceStyle | null } | null>(null)
  const [picker, setPicker] = useState<DeviceType | null | false>(false)   // false: closed; null: the type grid
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [movingId, setMovingId] = useState<string | null>(null)
  const [draft, setDraftState] = useState<Draft | null>(null)
  const draftRef = useRef<Draft | null>(null)
  const setDraft = (d: Draft | null) => { draftRef.current = d; setDraftState(d) }
  const [showCones, setShowCones] = useState(true)
  const [rotation, setRotation] = useState<Rotation>(0)
  const [scaleOpen, setScaleOpen] = useState(false)
  const [picking, setPicking] = useState<Pt[] | null>(null), [picked, setPicked] = useState<[Pt, Pt] | null>(null)
  const [photoPrint, setPhotoPrint] = useState<string | null>(null)   // progress of a photo of a print being added
  const undo = useRef<string[]>([])   // marks made here, newest last
  const photoInput = useRef<HTMLInputElement>(null)

  const marks = useMemo(() => (load.data?.marks ?? []).filter((m) => m.print_id === printId), [load.data, printId])
  const codes = useMemo(() => deviceCodes(load.data?.marks ?? []), [load.data])
  const photos = load.data?.photos ?? []
  const selected = marks.find((m) => m.id === selectedId) ?? null
  const ftPerPt = print?.ft_per_pt ?? null
  const hfov = useCallback((id: string | null) => cameras.data?.find((c) => c.id === id)?.hfov_deg ?? null, [cameras.data])

  // Cache edits: a change shows at once, then the next refetch brings everyone else's.
  // A refetch already on its way would bring the old row back for a moment: cancel it, and refetch once the save is in.
  const setData = (f: (d: WalkPrintsData) => WalkPrintsData) => {
    void queryClient.cancelQueries({ queryKey: key })
    queryClient.setQueryData<WalkPrintsData>(key, (d) => (d ? f(d) : d))
  }
  const refresh = () => queryClient.invalidateQueries({ queryKey: key })
  const fail = (what: string) => (e: unknown) => { toast.error(`Couldn’t ${what}: ${(e as Error).message}`); void refresh() }

  async function place(m: Omit<NewMark, 'walk_id' | 'print_id'>, select = true) {
    if (!print) return
    try {
      const row = await addMark(createClient(), { ...m, walk_id: walkId, print_id: print.id })
      undo.current.push(row.id)
      setData((d) => ({ ...d, marks: [...d.marks, row] }))
      if (select) setSelectedId(row.id)
    } catch (e) { fail('save the mark')(e) }
  }
  function patch(m: WalkMark, p: MarkPatch) {
    setData((d) => ({ ...d, marks: d.marks.map((x) => (x.id === m.id ? { ...x, ...(p as Partial<WalkMark>) } : x)) }))
    patchMark(createClient(), m.id, p).then((r) => { if (!r.length) fail('save')(new Error('it is no longer there')); else void refresh() }, fail('save'))
  }
  function remove(id: string) {
    setData((d) => ({ ...d, marks: d.marks.filter((x) => x.id !== id) }))
    if (selectedId === id) setSelectedId(null)
    deleteMark(createClient(), id).then(() => void refresh(), fail('delete'))
  }
  function undoLast() {
    const live = new Set((load.data?.marks ?? []).map((m) => m.id))
    for (let id = undo.current.pop(); id; id = undo.current.pop()) if (live.has(id)) return remove(id)
  }
  const pickTool = (t: Tool) => {
    setDraft(null); setMovingId(null); setPicking(null)
    if (t === 'device') return setPicker(null)
    setTool(t)
    if (t !== 'move') setSelectedId(null)
  }

  function click(p: Pt) {
    if (readOnly || !print) return
    if (picking) {
      if (!picking.length) return setPicking([p])
      setPicking(null); setPicked([picking[0], p]); return setScaleOpen(true)
    }
    if (movingId) {
      const m = marks.find((x) => x.id === movingId)
      setMovingId(null)
      return m && patch(m, { points: [p] as unknown as NonNullable<Json> })
    }
    switch (tool) {
      case 'device':
        if (device) void place({ kind: 'device', points: [p], device_type: device.type, device_style: device.style })
        return setTool('move')
      case 'note': case 'question': case 'photo':
        void place({ kind: tool, points: [p] })
        return setTool('move')
      case 'text':
        if (!words.trim()) return void toast.error('Type the words first, then tap the print')
        void place({ kind: 'text', points: [p], note: words.trim().slice(0, 80), color }, false)
        return setWords('')
      case 'cable':
        return setDraft({ kind: 'cable', points: [...(draftRef.current?.points ?? []), p], color })
      default:
        setSelectedId(null)
    }
  }
  function finishRun() {
    const d = draftRef.current
    if (d && d.points.length >= 2) void place({ kind: 'cable', points: d.points })
    setDraft(null)
  }
  const onDraw = !readOnly && DRAWN.includes(tool) ? {
    start: (p: Pt) => setDraft({ kind: tool as Draft['kind'], points: [p], color }),
    move: (p: Pt) => {
      const d = draftRef.current
      if (d) setDraft({ ...d, points: d.kind === 'pen' ? [...d.points, p] : [d.points[0], p] })
    },
    end: () => {
      const d = draftRef.current
      setDraft(null)
      if (!d || d.points.length < 2) return
      const [a, b] = [d.points[0], d.points.at(-1)!]
      if (d.kind !== 'pen' && Math.hypot(b[0] - a[0], b[1] - a[1]) < 2) return   // a tap, not a shape
      void place({ kind: d.kind, points: d.kind === 'pen' ? thinPoints(d.points, 0.75) : [a, b], color }, false)
    },
    cancel: () => setDraft(null),
  } : undefined

  // ---- prints
  const store: StoreSheet = async ({ file, pageCount }, sheet, draw, o) => {
    const db = createClient()
    const images = await storeTiles(db, prefix, sheet, draw, o)
    const { error } = await db.from('job_walk_prints').insert({
      id: sheet.id, walk_id: walkId, file_name: file.name, size_bytes: file.size, page_count: pageCount, page_no: sheet.pageNo,
      name: sheet.name, page_box: sheet.geom.view, page_rotate: sheet.geom.rotate, user_unit: sheet.geom.userUnit, images: images as unknown as NonNullable<Json>,
    })
    if (!error) return sheet.id
    if (error.code !== '23505') throw new Error(`${sheet.name} could not be recorded: ${error.message}`)
    // 23505: a retry of ours already recorded it, or someone else added this page of the same file at the same moment;
    // then theirs stands, our tiles go, and we show theirs.
    const { data: theirs } = await db.from('job_walk_prints').select('id').eq('walk_id', walkId).eq('file_name', file.name)
      .eq('size_bytes', file.size).eq('page_no', sheet.pageNo).maybeSingle()
    if (theirs && theirs.id !== sheet.id) {
      await removeImages(db, sheetPaths(prefix, sheet.id, images)).catch(() => {})
      return theirs.id
    }
    return sheet.id
  }
  async function addPhotoPrint(file: File) {
    const db = createClient(), id = crypto.randomUUID()
    let page: ReturnType<typeof imagePage> | null = null
    setPhotoPrint('Adding photo…')
    try {
      page = imagePage(await decodeCapped(file))
      const images = importPlan(page.geom), draw = pageDrawer(page, images, 'image/jpeg')
      try {
        await storeTiles(db, prefix, { id, name: 'Photo of print', geom: page.geom }, draw,
          { signal: new AbortController().signal, onProgress: (n, total) => setPhotoPrint(`Adding photo… ${Math.round((n / total) * 100)}%`) })
      } finally { draw.free() }
      const { error } = await db.from('job_walk_prints').insert({
        id, walk_id: walkId, file_name: `photo-${id.slice(0, 8)}.jpg`, size_bytes: file.size, page_count: 1, page_no: 1,
        name: `Photo ${new Date().toLocaleDateString()}`, page_box: page.geom.view, page_rotate: 0, user_unit: 1, images: images as unknown as NonNullable<Json>,
      })
      if (error) throw new Error(error.message)
      await refresh()
      setChosen(id)
    } catch (e) {
      toast.error(`Couldn’t add the photo: ${(e as Error).message}`)
    } finally {
      page?.release()
      setPhotoPrint(null)
    }
  }
  async function removePrint() {
    if (!print || !confirm(`Delete ${print.name || 'this print'} and its markup? Photos on its pins stay with the walk.`)) return
    try { await deletePrint(createClient(), print); setChosen(null); await refresh() } catch (e) { fail('delete the print')(e) }
  }

  if (load.isError) return <p role="alert" className="text-sm text-destructive">Couldn’t load the prints.</p>
  const placing = tool !== 'move' || !!movingId || !!picking
  const sheetLabel = print && scaleLabel(ftPerPt, print.user_unit)
  const runFeet = draft?.kind === 'cable' ? cableFeet(draft.points, ftPerPt) : null

  return (
    <section className={CARD_FRAME} aria-label="Prints">
      <div className={`${CARD_BAR} flex-wrap justify-between`}>
        <h2 className={CARD_HEAD}>Prints ({prints.length})</h2>
        {!readOnly && (
          <div className="flex flex-wrap items-start gap-2">
            <PdfImport label="Upload PDF" className="min-h-11 max-md:text-base" readOnly={false} prefix={prefix} store={store}
              imported={(f) => new Set(prints.filter((p) => p.file_name === f.name && p.size_bytes === f.size).map((p) => p.page_no))}
              onSheetDone={() => void refresh()} onFinished={(s) => s[0] && setChosen(s[0].id)} />
            <input ref={photoInput} type="file" accept="image/*" capture="environment" className="hidden" aria-label="Photo of a print"
              onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void addPhotoPrint(f) }} />
            <Button type="button" variant="outline" size="sm" className="min-h-11 max-md:text-base" disabled={!!photoPrint} onClick={() => photoInput.current?.click()}>
              <Camera className="mr-1 size-4" />{photoPrint ?? 'Photo of a print'}
            </Button>
          </div>
        )}
      </div>
      <div className={`${CARD_BODY} flex min-w-0 flex-col gap-3`}>
        {!prints.length ? (
          <p className="text-sm text-ink-muted max-sm:text-base">{load.isPending ? 'Loading prints…' : readOnly ? 'No prints on this walk.'
            : 'No prints yet. Upload the customer’s PDF or take a photo of a print, then mark it up: devices, notes, questions, cable runs and drawings.'}</p>
        ) : (
          <>
            <div role="tablist" aria-label="Sheets" className="flex min-w-0 gap-2 overflow-x-auto pb-1">
              {prints.map((p) => (
                <button key={p.id} type="button" role="tab" aria-selected={p.id === printId}
                  onClick={() => { setChosen(p.id); setSelectedId(null); setDraft(null); setRotation(0) }}
                  className="min-h-11 shrink-0 rounded-lg border border-line px-3 text-sm whitespace-nowrap aria-selected:border-navy aria-selected:bg-navy-50 aria-selected:font-semibold max-sm:text-base">
                  {p.name || p.file_name}
                </button>
              ))}
            </div>
            {!readOnly && (
              <div role="toolbar" aria-label="Markup tools" className="flex flex-wrap items-center gap-1.5">
                {TOOLS.map((t) => (
                  <Button key={t.id} type="button" variant={tool === t.id ? 'default' : 'outline'} size="sm" className={BTN} aria-pressed={tool === t.id}
                    onClick={() => pickTool(t.id)}>
                    <t.icon className="size-4" /><span className="max-sm:sr-only">{t.label}</span>
                  </Button>
                ))}
                {(DRAWN.includes(tool) || tool === 'text') && MARK_COLORS.map((c, i) => (
                  <button key={c} type="button" aria-label={COLOR_NAMES[i]} aria-pressed={color === c} onClick={() => setColor(c)}
                    className="size-11 rounded-full border-2 border-line aria-pressed:ring-2 aria-pressed:ring-navy" style={{ backgroundColor: c }} />
                ))}
                <Button type="button" variant="outline" size="sm" className={BTN} aria-label="Undo last mark" onClick={undoLast}><Undo2 className="size-4" /></Button>
                {tool === 'text' && <Input className="h-11 w-full text-base sm:w-64" maxLength={80} placeholder="Words, then tap the print"
                  aria-label="Text to place" value={words} onChange={(e) => setWords(e.target.value)} />}
              </div>
            )}
            {draft?.kind === 'cable' && (
              <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Cable run">
                <span className="text-base font-medium">{runFeet === null ? (draft.points.length > 1 ? 'Set scale for feet' : 'Tap each bend') : `${runFeet} ft so far`}</span>
                <Button type="button" className={BTN} disabled={draft.points.length < 2} onClick={finishRun}>Finish run</Button>
                <Button type="button" variant="outline" className={BTN} disabled={!draft.points.length}
                  onClick={() => setDraft(draft.points.length > 1 ? { ...draft, points: draft.points.slice(0, -1) } : null)}>Remove point</Button>
                <Button type="button" variant="ghost" className={BTN} onClick={() => setDraft(null)}>Discard</Button>
              </div>
            )}
            {(picking || movingId) && (
              <p role="status" className="text-base text-amber-800">
                {picking ? `Tap point ${picking.length + 1} of 2 a known distance apart.` : 'Tap the new spot on the print.'}
                <Button type="button" variant="ghost" className={BTN} onClick={() => { setPicking(null); setMovingId(null) }}>Cancel</Button>
              </p>
            )}
            <div className="grid min-w-0 gap-3 xl:grid-cols-[minmax(0,1fr)_340px]">
              <div className="grid min-w-0 lg:h-[min(75dvh,860px)]">
                {print && (
                  <SheetViewer key={print.id} geom={geomOf(print)} images={print.images as unknown as SheetImages} imageUrl={imageUrl}
                    rotation={rotation} onTurn={() => setRotation(((rotation + 90) % 360) as Rotation)} onClickPage={click} onDraw={onDraw}
                    pinchZoom toolbarClassName="max-lg:[&_button]:min-h-11 max-lg:[&_button]:min-w-11"
                    toolbar={<>
                      <label className="flex min-h-11 items-center gap-1 px-1 text-xs max-sm:text-sm">
                        <input type="checkbox" className="size-5" checked={showCones} onChange={(e) => setShowCones(e.target.checked)} /> Camera views
                      </label>
                      {readOnly ? <span className="px-2 text-xs">{sheetLabel ?? 'No scale'}</span>
                        : <Button variant="ghost" size="sm" className={sheetLabel ? '' : 'text-amber-700'} onClick={() => setScaleOpen(true)}>{sheetLabel ?? 'Set scale'}</Button>}
                    </>}>
                    <WalkPrintsLayer marks={marks} codes={codes} turn={(print.page_rotate + rotation) % 360} ftPerPt={ftPerPt} pageBox={print.page_box}
                      showCones={showCones} hfov={hfov} selectedId={selectedId} placing={placing} draft={draft}
                      photoCount={(id) => photos.filter((p) => p.print_mark_id === id).length}
                      onSelect={(m) => setSelectedId(m.id)} onCone={readOnly ? undefined : (m, c) => patch(m, c)} />
                  </SheetViewer>
                )}
              </div>
              <div className="flex min-w-0 flex-col gap-2">
                {selected ? (
                  <WalkMarkCard key={selected.id} mark={selected} code={codes.get(selected.id)} walkId={walkId} ftPerPt={ftPerPt} pageBox={print!.page_box}
                    cameras={cameras.data ?? []} photos={photos.filter((p) => p.print_mark_id === selected.id)} readOnly={readOnly}
                    onPatch={(p) => patch(selected, p)} onDelete={() => remove(selected.id)}
                    onMove={selected.points.length === 1 ? () => { setTool('move'); setMovingId(selected.id) } : undefined}
                    onClose={() => setSelectedId(null)} />
                ) : (
                  <p className="text-sm text-ink-muted max-sm:text-base">
                    {readOnly ? 'Tap a pin or a run to see it.' : 'Pick a tool, then tap the print. Pen, arrow and cloud draw with one finger; two fingers zoom and pan. Tap a pin to add its photos and notes.'}
                  </p>
                )}
                {!readOnly && print && (
                  <Button type="button" variant="ghost" className={cn(BTN, 'self-start text-destructive')} onClick={() => void removePrint()}>
                    <Trash2 className="mr-1 size-4" />Delete this print
                  </Button>
                )}
              </div>
            </div>
          </>
        )}
      </div>
      <Dialog open={picker !== false} onOpenChange={(o) => { if (!o) setPicker(false) }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>{picker ? 'Which style?' : 'Which device?'}</DialogTitle></DialogHeader>
          <DeviceOptions type={picker || null}
            onType={(t) => { if (hasStyles(t)) return setPicker(t); setDevice({ type: t, style: null }); setTool('device'); setPicker(false) }}
            onStyle={(s) => { setDevice({ type: picker as DeviceType, style: s }); setTool('device'); setPicker(false) }} />
          <p className="text-sm text-ink-muted">Then tap the print where it goes.</p>
        </DialogContent>
      </Dialog>
      {print && !readOnly && !picking && (
        <ScaleDialog key={`scale-${print.id}`} open={scaleOpen} sheetName={print.name || print.file_name} ftPerPt={ftPerPt} userUnit={print.user_unit}
          picked={picked} runsOnSheet={0}
          onPickPoints={() => { setScaleOpen(false); setPicked(null); setPicking([]) }}
          onSave={(v) => {
            setScaleOpen(false); setPicked(null)
            queryClient.setQueryData<WalkPrintsData>(key, (d) => d && ({ ...d, prints: d.prints.map((p) => (p.id === print.id ? { ...p, ft_per_pt: v } : p)) }))
            patchPrint(createClient(), print.id, { ft_per_pt: v }).catch(fail('save the scale'))
          }}
          onClose={() => { setScaleOpen(false); setPicked(null) }} />
      )}
    </section>
  )
}

