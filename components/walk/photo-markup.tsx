'use client'

import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { drawMarks, fontSize, hitMark, MARK_COLORS, MAX_MARKS, MAX_TEXT, moveMark, type Mark, type Point, type Tool } from '@/lib/walk-markup'

const TOOLS: { value: Tool | 'select'; label: string }[] = [
  { value: 'select', label: 'Select' }, { value: 'arrow', label: 'Arrow' }, { value: 'box', label: 'Box' },
  { value: 'circle', label: 'Circle' }, { value: 'cloud', label: 'Cloud' }, { value: 'pen', label: 'Pen' }, { value: 'text', label: 'Text' },
]
const COLOR_NAMES = ['Red', 'Yellow', 'Green', 'Blue', 'Black']
const MAX_SIDE = 2400   // the saved marked copy's long side, in pixels
const BTN = 'h-11 min-w-11 border-white/30 bg-transparent px-2.5 text-white hover:bg-white/15 aria-pressed:bg-white aria-pressed:text-neutral-900'

/** The photo drawn at up to MAX_SIDE with the marks on it, as a JPEG. */
async function renderMarked(img: HTMLImageElement, marks: Mark[]): Promise<Blob> {
  const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight))
  const w = Math.round(img.naturalWidth * scale), h = Math.round(img.naturalHeight * scale)
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')!
  ctx.drawImage(img, 0, 0, w, h)
  drawMarks(ctx, marks, w, h)
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Couldn’t draw the photo'))), 'image/jpeg', 0.88))
}

// Full-screen markup for a walk photo (design 2026-12-03). onSave gets the marked JPEG and the marks, or null and no
// marks when every mark was removed.
export function PhotoMarkup({ source, initial, saving, skipLabel = 'Skip', onSkip, onSave, onDiscard }: {
  source: Blob
  initial: Mark[]
  saving: boolean
  skipLabel?: string
  onSkip: () => void
  onSave: (marked: Blob | null, marks: Mark[]) => void
  onDiscard?: () => void   // a new photo can be dropped without saving (e.g. after a failed upload)
}) {
  const areaRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [img, setImg] = useState<HTMLImageElement | null>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  const [marks, setMarks] = useState<Mark[]>(initial)
  const [history, setHistory] = useState<Mark[][]>([])
  const [tool, setTool] = useState<Tool | 'select'>('arrow')
  const [color, setColor] = useState<string>(MARK_COLORS[0])
  const [thick, setThick] = useState(false)
  const [words, setWords] = useState('')
  const [selected, setSelected] = useState(-1)
  // The shape being drawn and the mark being dragged live in refs: pointer events can outrun renders on a slow phone.
  const [draft, setDraftState] = useState<Mark | null>(null)
  const draftRef = useRef<Mark | null>(null)
  const setDraft = (m: Mark | null) => { draftRef.current = m; setDraftState(m) }
  const drag = useRef<{ from: Point; base: Mark[]; index: number; moved: boolean } | null>(null)
  const [busy, setBusy] = useState(false)
  // Two fingers zoom and pan the photo (CSS transform on the canvas; `at` reads the transformed box, so marks still land
  // under the finger); they never draw. One finger, a mouse or a pen draws.
  const [zoom, setZoom] = useState({ k: 1, x: 0, y: 0 })
  const touches = useRef(new Map<number, Point>())
  const pinch = useRef<{ d: number; m: Point; z: typeof zoom; base: Point } | null>(null)
  const pair = () => { const [a, b] = [...touches.current.values()]; return { d: Math.hypot(b[0] - a[0], b[1] - a[1]), m: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] as Point } }

  useEffect(() => {
    const url = URL.createObjectURL(source)
    const image = new Image()
    image.onload = () => setImg(image)
    image.onerror = () => toast.error('Couldn’t open the photo')
    image.src = url
    return () => URL.revokeObjectURL(url)
  }, [source])

  // The photo fills the space between the bars, keeping its shape.
  useEffect(() => {
    const area = areaRef.current
    if (!area || !img) return
    const fit = () => {
      const scale = Math.min(area.clientWidth / img.naturalWidth, area.clientHeight / img.naturalHeight)
      setSize({ w: Math.floor(img.naturalWidth * scale), h: Math.floor(img.naturalHeight * scale) })
    }
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(area)
    return () => ro.disconnect()
  }, [img])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !img || !size.w) return
    const dpr = window.devicePixelRatio || 1
    canvas.width = Math.round(size.w * dpr)
    canvas.height = Math.round(size.h * dpr)
    const ctx = canvas.getContext('2d')!
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.drawImage(img, 0, 0, size.w, size.h)
    drawMarks(ctx, draft ? [...marks, draft] : marks, size.w, size.h)
    const m = marks[selected]
    if (m) {   // a dashed frame around the selected mark
      const xs = m.points.map((p) => p[0] * size.w), ys = m.points.map((p) => p[1] * size.h)
      if (m.kind === 'text') {   // a label's frame covers its words
        const fs = fontSize(m, size.w, size.h)
        xs.push(xs[0] + (m.text ?? '').length * fs * 0.6)
        ys.push(ys[0] + fs)
      }
      const x1 = Math.min(...xs) - 8, y1 = Math.min(...ys) - 8
      const x2 = Math.max(...xs) + 8, y2 = Math.max(...ys) + 8
      ctx.setLineDash([6, 4])
      ctx.lineWidth = 2
      ctx.strokeStyle = '#ffffff'
      ctx.strokeRect(x1, y1, x2 - x1, y2 - y1)
    }
  }, [img, size, marks, draft, selected])

  const commit = (next: Mark[]) => {
    setHistory((h) => [...h, marks])
    setMarks(next)
  }
  const at = (e: React.PointerEvent): Point => {
    const r = e.currentTarget.getBoundingClientRect()
    return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))]
  }

  const down = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId)
    if (e.pointerType === 'touch') {
      touches.current.set(e.pointerId, [e.clientX, e.clientY])
      if (touches.current.size >= 2) {   // a second finger: drop what the first started, and pinch
        setDraft(null)
        if (drag.current?.moved) setMarks(drag.current.base)
        drag.current = null
        const r = e.currentTarget.getBoundingClientRect()   // its unzoomed top left: the transform's origin is 0 0
        pinch.current = { ...pair(), z: zoom, base: [r.left - zoom.x, r.top - zoom.y] }
        return
      }
    }
    if (pinch.current) return
    const p = at(e)
    if (tool === 'select') {
      const i = hitMark(marks, p[0], p[1], size.w, size.h)
      setSelected(i)
      drag.current = i >= 0 ? { from: p, base: marks, index: i, moved: false } : null
      return
    }
    if (marks.length >= MAX_MARKS) return void toast.error(`At most ${MAX_MARKS} marks on one photo`)
    if (tool === 'text') {
      if (!words.trim()) return void toast.error('Type the words first, then tap the photo')
      const label: Mark = { kind: 'text', color, thick, points: [p], text: words.trim().slice(0, MAX_TEXT) }
      // Anchored at its top left: pulled in so the words stay on the photo.
      const fs = fontSize(label, size.w, size.h)
      const x = Math.max(0, Math.min(p[0], 1 - (label.text!.length * fs * 0.6) / size.w))
      const y = Math.max(0, Math.min(p[1], 1 - fs / size.h))
      commit([...marks, { ...label, points: [[x, y]] }])
      setWords('')
      return
    }
    setDraft({ kind: tool, color, thick, points: tool === 'pen' ? [p] : [p, p] })
  }
  const move = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (touches.current.has(e.pointerId)) touches.current.set(e.pointerId, [e.clientX, e.clientY])
    if (pinch.current) {
      if (touches.current.size < 2) return
      const s = pinch.current, now = pair(), k = Math.min(6, Math.max(1, (s.z.k * now.d) / (s.d || 1)))
      // the photo point that was between the fingers stays between them
      const px = (s.m[0] - s.base[0] - s.z.x) / s.z.k, py = (s.m[1] - s.base[1] - s.z.y) / s.z.k
      return setZoom(k === 1 ? { k: 1, x: 0, y: 0 } : { k, x: now.m[0] - s.base[0] - k * px, y: now.m[1] - s.base[1] - k * py })
    }
    const p = at(e)
    const d = drag.current
    const current = draftRef.current
    if (d) {
      d.moved = true
      const moved = moveMark(d.base[d.index], p[0] - d.from[0], p[1] - d.from[1])
      setMarks(d.base.map((m, i) => (i === d.index ? moved : m)))
    } else if (current) {
      setDraft({ ...current, points: current.kind === 'pen' ? [...current.points, p] : [current.points[0], p] })
    }
  }
  const up = (e: React.PointerEvent<HTMLCanvasElement>) => {
    touches.current.delete(e.pointerId)
    if (pinch.current) { if (!touches.current.size) pinch.current = null; return }
    const d = drag.current
    drag.current = null
    if (d?.moved) setHistory((h) => [...h, d.base])
    const draft = draftRef.current
    if (!draft) return
    setDraft(null)
    const [a, b] = [draft.points[0], draft.points[draft.points.length - 1]]
    const big = draft.kind === 'pen' ? draft.points.length > 1 : Math.hypot(b[0] - a[0], b[1] - a[1]) > 0.01
    if (big) commit([...marks, draft])
  }

  const undo = () => {
    if (!history.length) return
    setMarks(history[history.length - 1])
    setHistory((h) => h.slice(0, -1))
    setSelected(-1)
  }
  const save = async () => {
    if (!img) return
    if (!marks.length) return onSave(null, [])
    setBusy(true)
    try {
      onSave(await renderMarked(img, marks), marks)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div role="dialog" aria-modal="true" aria-label="Mark up photo" className="fixed inset-0 z-50 flex flex-col bg-neutral-950 text-white">
      <div className="flex flex-wrap items-center gap-1.5 border-b border-white/15 p-2">
        {TOOLS.map((t) => (
          <Button key={t.value} type="button" size="sm" variant="outline" className={BTN} aria-pressed={tool === t.value}
            onClick={() => { setTool(t.value); if (t.value !== 'select') setSelected(-1) }}>{t.label}</Button>
        ))}
        <span className="mx-1 h-6 w-px bg-white/20" aria-hidden />
        {MARK_COLORS.map((c, i) => (
          <button key={c} type="button" aria-label={COLOR_NAMES[i]} aria-pressed={color === c} onClick={() => setColor(c)}
            className="size-11 rounded-full border-2 border-white/40 aria-pressed:border-white aria-pressed:ring-2 aria-pressed:ring-white"
            style={{ backgroundColor: c }} />
        ))}
        <Button type="button" size="sm" variant="outline" className={BTN} aria-pressed={thick} onClick={() => setThick((v) => !v)}>
          {thick ? 'Thick' : 'Thin'}
        </Button>
        <span className="mx-1 h-6 w-px bg-white/20" aria-hidden />
        <Button type="button" size="sm" variant="outline" className={BTN} disabled={!history.length} onClick={undo}>Undo</Button>
        <Button type="button" size="sm" variant="outline" className={BTN} disabled={!marks.length} onClick={() => { commit([]); setSelected(-1) }}>Clear</Button>
        {selected >= 0 && (
          <Button type="button" size="sm" variant="outline" className={BTN}
            onClick={() => { commit(marks.filter((_, i) => i !== selected)); setSelected(-1) }}>Delete</Button>
        )}
        {tool === 'text' && (
          <Input className="h-11 w-full bg-white text-base text-neutral-900 sm:w-64" maxLength={MAX_TEXT} placeholder="Words, then tap the photo"
            aria-label="Text to place" value={words} onChange={(e) => setWords(e.target.value)} />
        )}
      </div>
      <div ref={areaRef} className="flex min-h-0 flex-1 items-center justify-center overflow-hidden p-2">
        {img ? (
          <canvas ref={canvasRef} aria-label="Photo to mark up" className="touch-none select-none"
            style={{ width: size.w, height: size.h, cursor: tool === 'select' ? 'pointer' : 'crosshair', transformOrigin: '0 0', transform: `translate(${zoom.x}px, ${zoom.y}px) scale(${zoom.k})` }}
            onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} />
        ) : <p className="text-sm text-white/70">Opening photo…</p>}
      </div>
      <div className="flex items-center justify-between gap-2 border-t border-white/15 p-2">
        <span className="flex items-center gap-2 text-xs text-white/70">{marks.length} mark{marks.length === 1 ? '' : 's'}
          {zoom.k > 1 && <Button type="button" size="sm" variant="outline" className={BTN} onClick={() => setZoom({ k: 1, x: 0, y: 0 })}>Fit</Button>}</span>
        <div className="flex gap-2">
          {onDiscard && <Button type="button" variant="outline" className={BTN} disabled={saving || busy} onClick={onDiscard}>Discard</Button>}
          <Button type="button" variant="outline" className={BTN} disabled={saving || busy} onClick={onSkip}>{skipLabel}</Button>
          <Button type="button" className="h-11" disabled={!img || saving || busy} onClick={save}>{saving || busy ? 'Saving…' : 'Save'}</Button>
        </div>
      </div>
    </div>
  )
}
