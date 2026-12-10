'use client'

import { Expand, Maximize, Minus, Plus, RotateCw, Shrink } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type PointerEvent, type ReactNode } from 'react'
import { cn } from 'cn'
import { Button } from '@/components/ui/button'
import {
  fitView, imageMatrix, insidePage, MAX_ZOOM, pinchView, screenToPage, viewMatrix, zoomAt, type PageGeom, type Pt, type Rotation, type View,
} from '@/lib/takeoff/geometry'
import { pickLevel, visibleTiles, type SheetImages, type Tile } from '@/lib/takeoff/render-plan'

// Shows a sheet from its stored images only (no PDF.js): the overview always, the sharper tiles for what is on screen once
// the view stops moving. While a pan or zoom moves, matrices are written straight onto the elements and React does not render.
type Props = {
  geom: PageGeom; images: SheetImages
  imageUrl: (level: number, col: number, row: number, fresh?: boolean) => Promise<string>
  rotation: Rotation
  onTurn: () => void
  onClickPage?: (p: Pt, e: { shiftKey: boolean; detail: number }) => void
  onMovePage?: (p: Pt | null) => void
  toolbar?: ReactNode   // shown first in the viewer's toolbar (the sheet's scale)
  pinchZoom?: boolean   // two fingers zoom and pan (Plans); off, touch behaves as it always has (takeoff)
  toolbarClassName?: string   // extra classes for the toolbar (Plans: 44 px buttons on phones)
  // Walk prints' pen, arrow and cloud: one finger (or the mouse, or a pen) draws instead of panning; a second finger
  // cancels the stroke and pinches as usual. Points are in page space.
  onDraw?: { start: (p: Pt) => void; move: (p: Pt) => void; end: () => void; cancel: () => void }
  children?: ReactNode
}
type Settled = { view: View; level: number; tiles: (Tile & { key: string })[]; pct: number }

const SETTLE_MS = 120, DRAG_PX = 4
const css = (m: number[]) => `matrix(${m.join(',')})`

export function SheetViewer(props: Props) {
  const { images, imageUrl } = props
  const latest = useRef(props)
  const rootRef = useRef<HTMLDivElement>(null), overviewRef = useRef<HTMLImageElement>(null)
  const layerRef = useRef<HTMLDivElement>(null), svgRef = useRef<SVGSVGElement>(null), gRef = useRef<SVGGElement>(null)
  const viewRef = useRef<View | null>(null), boxRef = useRef({ w: 0, h: 0 }), atFit = useRef(true)
  const timers = useRef({ raf: 0, settle: 0 }), failedTiles = useRef(new Set<string>()), epoch = useRef(0)
  const drag = useRef<{ id: number; x: number; y: number; view: View; moved: boolean } | null>(null), dragged = useRef(false)
  // pinchZoom only: where each finger is now, and the two fingers and view a pinch started from.
  const touches = useRef(new Map<number, Pt>()), pinch = useRef<{ a: Pt; b: Pt; view: View } | null>(null)
  const drawing = useRef<number | null>(null)   // onDraw: the pointer drawing now
  const [settled, setSettled] = useState<Settled | null>(null)
  const [attempt, setAttempt] = useState(0)   // each attempt after the first signs the overview's URL again
  const [overview, setOverview] = useState<{ src?: string; state: 'loading' | 'ok' | 'failed' }>({ state: 'loading' })
  // Plans only: the viewer can cover the whole screen (a CSS overlay, since iPhones have no element full screen).
  const [full, setFull] = useState(false), fullRef = useRef(false)

  // Plans only: at the fitted view one finger scrolls the page (there is nothing to pan yet) and two fingers zoom;
  // once zoomed in, or full screen, one finger pans the sheet. Takeoff keeps touch-none.
  function setTouch() {
    if (latest.current.pinchZoom && rootRef.current) rootRef.current.style.touchAction = atFit.current && !fullRef.current && !latest.current.onDraw ? 'pan-y' : 'none'
  }

  const fitZoom = () => fitView(latest.current.geom, latest.current.rotation, boxRef.current.w, boxRef.current.h).zoom

  function apply(v: View) {
    const { geom, images } = latest.current
    overviewRef.current?.style.setProperty('transform', css(imageMatrix(geom, v, images.levels[0].scale)))
    const layer = layerRef.current
    if (layer) layer.style.transform = css(imageMatrix(geom, v, images.levels[Number(layer.dataset.level)].scale))
    gRef.current?.setAttribute('transform', css(viewMatrix(geom, v)))
    svgRef.current?.style.setProperty('--k', String(1 / v.zoom))
  }

  function settle() {
    const v = viewRef.current
    if (!v) return
    const { geom, images } = latest.current, { w, h } = boxRef.current
    const level = pickLevel(images, v.zoom, window.devicePixelRatio || 1)
    const n = ++epoch.current, retry = failedTiles.current
    const tiles = level === 0 ? [] : visibleTiles(geom, v, images.levels[level], images.tile, w, h).map((t) => {
      const id = `${level}/${t.col}_${t.row}`
      return { ...t, key: retry.has(id) ? `${id}@${n}` : id }   // a new key remounts a tile that failed, so it is asked for again
    })
    retry.clear()
    setSettled({ view: v, level, tiles, pct: Math.round((v.zoom / fitZoom()) * 100) })
  }

  function move(v: View) {
    viewRef.current = v
    if (atFit.current) { atFit.current = false; setTouch() }
    if (!timers.current.raf) timers.current.raf = requestAnimationFrame(() => { timers.current.raf = 0; apply(viewRef.current!) })
    clearTimeout(timers.current.settle)
    timers.current.settle = window.setTimeout(settle, SETTLE_MS)
  }

  function fit() {
    const { geom, rotation } = latest.current, { w, h } = boxRef.current
    viewRef.current = fitView(geom, rotation, w, h)
    atFit.current = true
    setTouch()
    clearTimeout(timers.current.settle)
    apply(viewRef.current)
    settle()
  }

  function zoomBy(factor: number, at: Pt) {
    const f = fitZoom()
    if (viewRef.current) move(zoomAt(viewRef.current, at, factor, f / 2, MAX_ZOOM))
  }

  const local = (e: { clientX: number; clientY: number }): Pt => {
    const r = rootRef.current!.getBoundingClientRect()
    return [e.clientX - r.left, e.clientY - r.top]
  }

  useLayoutEffect(() => { latest.current = props })

  // Measure the box; refit while the view is still the fitted one, otherwise only fetch the tiles the new size shows.
  useLayoutEffect(() => {
    const el = rootRef.current!, t = timers.current
    const measure = () => { const r = el.getBoundingClientRect(); boxRef.current = { w: r.width, h: r.height } }
    measure()
    const ro = new ResizeObserver(() => { measure(); if (atFit.current) fit(); else settle() })
    ro.observe(el)
    return () => { ro.disconnect(); cancelAnimationFrame(t.raf); clearTimeout(t.settle) }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mount only; the handlers read the latest props through refs
  }, [])

  // A new turn refits (zoom and pan are not kept). The parent keys the viewer by sheet, so a new sheet is a fresh mount.
  // eslint-disable-next-line react-hooks/exhaustive-deps -- fit() reads the latest props through a ref
  useLayoutEffect(() => fit(), [props.rotation])

  // Every render: React does not own the transforms, so put the live view back onto whatever it just mounted.
  useLayoutEffect(() => { if (viewRef.current) apply(viewRef.current) })

  useEffect(() => {
    const el = rootRef.current!
    const onWheel = (e: WheelEvent) => { e.preventDefault(); zoomBy(Math.exp(-e.deltaY * 0.0015), local(e)) }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the handlers read the latest props through refs
  }, [])

  useEffect(() => {
    let live = true
    imageUrl(0, 0, 0, attempt > 0).then(
      (u) => live && setOverview({ state: 'loading', src: u }),
      () => live && failOverview(),
    )
    return () => { live = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- failOverview only reads `attempt`
  }, [imageUrl, attempt])

  // The first failure asks again by itself; the second shows the message and Retry.
  function failOverview() {
    if (attempt % 2 === 0) setAttempt(attempt + 1)
    else setOverview({ state: 'failed' })
  }

  // eslint-disable-next-line react-hooks/exhaustive-deps -- setTouch reads the latest props through a ref
  useEffect(() => setTouch(), [!!props.onDraw])

  useEffect(() => {
    fullRef.current = full
    setTouch()
    if (!full) return
    const root = document.documentElement, before = root.style.overflow
    root.style.overflow = 'hidden'   // the page behind does not scroll under the sheet
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setFull(false) }
    window.addEventListener('keydown', onKey)
    return () => { root.style.overflow = before; window.removeEventListener('keydown', onKey) }
  }, [full])

  const shown = overview.state === 'ok' && settled
  const level = settled?.level ?? 0, L = images.levels[level]
  const stop = { onPointerDown: (e: PointerEvent) => e.stopPropagation(), onClick: (e: MouseEvent) => e.stopPropagation() }

  return (
    <div ref={rootRef}
      data-testid={shown ? 'sheet-viewer' : undefined}
      data-zoom={shown ? settled.view.zoom : undefined} data-pan-x={shown ? settled.view.panX : undefined}
      data-pan-y={shown ? settled.view.panY : undefined} data-rotation={shown ? settled.view.rotation : undefined}
      className={cn('min-w-0 cursor-crosshair select-none overflow-hidden bg-muted', !props.pinchZoom && 'touch-none',
        full ? 'fixed inset-0 z-50 h-dvh pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]' : 'relative h-[70dvh] min-h-[360px] rounded-md ring-1 ring-border lg:h-auto')}
      onPointerDown={(e) => {
        if (props.pinchZoom && e.pointerType === 'touch') {
          touches.current.set(e.pointerId, local(e))
          if (touches.current.size === 2 && viewRef.current) {
            const [a, b] = [...touches.current.values()]
            pinch.current = { a, b, view: viewRef.current }
            drag.current = null
            if (drawing.current !== null) { drawing.current = null; latest.current.onDraw?.cancel() }
            dragged.current = true   // a pinch is never a click
            e.currentTarget.setPointerCapture(e.pointerId)
            return
          }
        }
        if (drag.current || pinch.current || e.button !== 0) return
        if (latest.current.onDraw && viewRef.current) {
          if (drawing.current !== null) return
          drawing.current = e.pointerId
          dragged.current = true   // a stroke is never a click
          e.currentTarget.setPointerCapture(e.pointerId)
          return latest.current.onDraw.start(screenToPage(local(e), latest.current.geom, viewRef.current))
        }
        dragged.current = false
        const [x, y] = local(e)
        drag.current = { id: e.pointerId, x, y, view: viewRef.current!, moved: false }
        e.currentTarget.setPointerCapture(e.pointerId)
      }}
      onPointerMove={(e) => {
        const p = local(e), d = drag.current
        // A finger has no hover: on touch a move is a pan, not the pointer moving over the sheet.
        if (viewRef.current && e.pointerType !== 'touch') latest.current.onMovePage?.(screenToPage(p, latest.current.geom, viewRef.current))
        if (touches.current.has(e.pointerId)) touches.current.set(e.pointerId, p)
        if (drawing.current === e.pointerId && viewRef.current) return latest.current.onDraw?.move(screenToPage(p, latest.current.geom, viewRef.current))
        if (pinch.current && touches.current.size === 2) {
          const [a, b] = [...touches.current.values()], s = pinch.current
          return move(pinchView(s.view, s.a, s.b, a, b, fitZoom() / 2, MAX_ZOOM))
        }
        if (!d || d.id !== e.pointerId) return
        const dx = p[0] - d.x, dy = p[1] - d.y
        if (!d.moved && Math.hypot(dx, dy) >= DRAG_PX) d.moved = true
        if (d.moved) move({ ...d.view, panX: d.view.panX + dx, panY: d.view.panY + dy })
      }}
      onPointerUp={(e) => {
        touches.current.delete(e.pointerId)
        if (touches.current.size === 0) pinch.current = null   // the finger left after a pinch does not pan
        if (drawing.current === e.pointerId) { drawing.current = null; latest.current.onDraw?.end() }
        if (drag.current?.id === e.pointerId) { dragged.current = drag.current.moved; drag.current = null }
      }}
      onPointerCancel={(e) => {
        touches.current.delete(e.pointerId); if (touches.current.size === 0) pinch.current = null; drag.current = null
        if (drawing.current === e.pointerId) { drawing.current = null; latest.current.onDraw?.cancel() }
      }}
      onPointerLeave={() => latest.current.onMovePage?.(null)}
      onClick={(e) => {
        // A press and release under 4 px apart is a click; a drag is not.
        if (dragged.current || !viewRef.current) { dragged.current = false; return }
        const p = screenToPage(local(e), latest.current.geom, viewRef.current)
        if (insidePage(p, latest.current.geom)) latest.current.onClickPage?.(p, { shiftKey: e.shiftKey, detail: e.detail })
      }}
    >
      {overview.state === 'failed' ? (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-4 text-center text-sm" {...stop}>
          <p>This sheet&rsquo;s image could not be loaded.</p>
          <Button variant="outline" size="sm" onClick={() => { setOverview({ state: 'loading' }); setAttempt(attempt + 1) }}>Retry</Button>
        </div>
      ) : (
        <>
          {overview.state === 'loading' && (
            <p role="status" className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-muted-foreground">Loading sheet…</p>
          )}
          {/* eslint-disable-next-line @next/next/no-img-element -- a signed Storage link, not an asset the image loader may fetch */}
          {overview.src && <img ref={overviewRef} src={overview.src} alt="" draggable={false}
            onLoad={() => setOverview((o) => ({ ...o, state: 'ok' }))} onError={failOverview}
            className="absolute top-0 left-0 max-w-none origin-top-left bg-white"
            style={{ width: images.levels[0].width, height: images.levels[0].height }} />}
          {level > 0 && (
            <div ref={layerRef} data-level={level} className="absolute top-0 left-0 origin-top-left" style={{ width: L.width, height: L.height }}>
              {settled!.tiles.map((t) => (
                <TileImage key={t.key} imageUrl={imageUrl} level={level} t={t} onFail={(id) => failedTiles.current.add(id)} />
              ))}
            </div>
          )}
          <svg ref={svgRef} className="pointer-events-none absolute inset-0 size-full overflow-visible">
            <g ref={gRef}>{props.children}</g>
          </svg>
        </>
      )}
      {/* Wraps rather than running off a phone-width viewer's left edge. */}
      <div className={cn('absolute top-2 right-2 flex max-w-[calc(100%-1rem)] flex-wrap items-center justify-end gap-1 rounded-md border bg-background/90 p-1 shadow-sm', full && 'top-[calc(env(safe-area-inset-top)+0.5rem)]', props.toolbarClassName)} {...stop}>
        {props.toolbar}
        <Button variant="ghost" size="icon-sm" className="pointer-coarse:size-11" aria-label="Zoom out" onClick={() => zoomBy(1 / 1.25, [boxRef.current.w / 2, boxRef.current.h / 2])}><Minus /></Button>
        <span className="w-12 text-center text-xs tabular-nums">{settled ? `${settled.pct}%` : ''}</span>
        <Button variant="ghost" size="icon-sm" className="pointer-coarse:size-11" aria-label="Zoom in" onClick={() => zoomBy(1.25, [boxRef.current.w / 2, boxRef.current.h / 2])}><Plus /></Button>
        <Button variant="ghost" size="icon-sm" className="pointer-coarse:size-11" aria-label="Fit" onClick={fit}><Maximize /></Button>
        <Button variant="ghost" size="icon-sm" className="pointer-coarse:size-11" aria-label="Rotate" onClick={() => latest.current.onTurn()}><RotateCw /></Button>
        {props.pinchZoom && (
          <Button variant={full ? 'default' : 'ghost'} size="icon-sm" className="pointer-coarse:size-11" aria-label={full ? 'Exit full screen' : 'Full screen'} aria-pressed={full} onClick={() => setFull(!full)}>
            {full ? <Shrink /> : <Expand />}
          </Button>
        )}
      </div>
    </div>
  )
}

// One tile at its place in its level. A tile that fails is left out (the overview covers it) and asked for at the next settle.
function TileImage({ imageUrl, level, t, onFail }: {
  imageUrl: Props['imageUrl']; level: number; t: Tile; onFail: (id: string) => void
}) {
  const [src, setSrc] = useState<string>(), [failed, setFailed] = useState(false)
  const id = `${level}/${t.col}_${t.row}`
  useEffect(() => {
    let live = true
    imageUrl(level, t.col, t.row).then((u) => live && setSrc(u), () => { if (live) { onFail(id); setFailed(true) } })
    return () => { live = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a tile is one image for its whole life (its key says which)
  }, [])
  if (!src || failed) return null
  // eslint-disable-next-line @next/next/no-img-element -- a signed Storage link, not an asset the image loader may fetch
  return <img src={src} alt="" data-tile={id} decoding="async" draggable={false}
    onError={() => { onFail(id); setFailed(true) }}
    className="absolute max-w-none" style={{ left: t.x, top: t.y, width: t.w, height: t.h }} />
}
