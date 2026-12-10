'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ImportDialog } from '@/components/takeoff/import-dialog'
import { at, MarksLayer, type MarkView } from '@/components/takeoff/marks-layer'
import { Palette } from '@/components/takeoff/palette'
import { SheetStrip } from '@/components/takeoff/sheet-strip'
import { ScaleDialog, scaleLabel } from '@/components/takeoff/scale-dialog'
import { SheetViewer } from '@/components/takeoff/sheet-viewer'
import { Button } from '@/components/ui/button'
import type { EstimateData, EstimateEdit } from '@/lib/estimate-data'
import type { AssemblyRow, ItemRow } from '@/lib/library'
import { roundToScale } from '@/lib/money'
import type { EstimateTotals } from '@/lib/pricing'
import { createClient } from '@/lib/supabase/client'
import type { Pt, Rotation } from '@/lib/takeoff/geometry'
import { itemDevices, lineDevice, paletteRows } from '@/lib/takeoff/palette'
import { polylineLength, replacesTypedQuantity } from '@/lib/takeoff/quantity'
import { geomOf, type SheetImages } from '@/lib/takeoff/render-plan'
import { imageSigner, tilePrefix } from '@/lib/takeoff/sheet-images'
import { useWalkReference } from '@/components/walk/walk-reference'
import { nextStyle } from '@/lib/takeoff/style'
import { inverse, stillApplies } from '@/lib/takeoff/undo'

// The Takeoff tab: sheet strip, viewer (Task 7), palette (Task 9). Rendered by the page only while the tab is shown.
export function TakeoffView(props: {
  data: EstimateData; totals: EstimateTotals; library: { items: ItemRow[]; assemblies: AssemblyRow[] }
  readOnly: boolean; edit: (e: EstimateEdit) => void; activeLineId: string | null; onActiveLine: (id: string | null) => void
}) {
  const { data, readOnly, edit } = props
  // A converted walk's sheets keep their tiles under the walk (images.prefix); the rest are under the estimate.
  const sheetsRef = useRef(data.sheets)
  useEffect(() => { sheetsRef.current = data.sheets })
  const signer = useMemo(() => imageSigner(createClient(),
    (id) => tilePrefix(sheetsRef.current.find((s) => s.id === id)?.images as SheetImages | undefined, data.estimate.id)), [data.estimate.id])
  const [chosen, setChosen] = useState<string | null>(null)
  const sheet = data.sheets.find((s) => s.id === chosen) ?? data.sheets[0] ?? null   // the first sheet on open
  const sheetId = sheet?.id
  // The viewer knows no bucket: it gets the sheet's images through this.
  const imageUrl = useCallback((level: number, col: number, row: number, fresh?: boolean) => signer(sheetId!, level, col, row, fresh), [signer, sheetId])
  // Scale: the dialog, and the two points being picked on the sheet for it (Escape cancels the picking).
  const [scaleOpen, setScaleOpen] = useState(false)
  const [picking, setPicking] = useState<Pt[] | null>(null), [picked, setPicked] = useState<[Pt, Pt] | null>(null)
  const [hover, setHover] = useState<Pt | null>(null)
  const ftPerPt = data.sheetStates.find((s) => s.sheet_id === sheetId)?.ft_per_pt ?? null
  const label = sheet && scaleLabel(ftPerPt, sheet.user_unit)
  // The active item lives in the page (the Lines tab can open Takeoff on a line); a line deleted meanwhile is no longer active.
  const active = data.lines.find((l) => l.id === props.activeLineId) ?? null
  const [filter, setFilter] = useState(''), [onlyActive, setOnlyActive] = useState(false)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const items = useMemo(() => itemDevices(props.library.items), [props.library.items])
  const rows = paletteRows(data, sheetId ?? null, filter, items)
  const choose = (id: string) => { setChosen(id); setPicking(null); setPicked(null); setScaleOpen(false); setSelectedId(null) }

  // A run being drawn for the active length line on this sheet. Changing sheet or active line discards it; nothing is saved
  // until it is finished.
  const [draft, setDraft] = useState<{ lineId: string; sheetId: string; points: Pt[] } | null>(null)
  if (draft && (draft.lineId !== active?.id || draft.sheetId !== sheetId)) { setDraft(null); setHover(null) }
  const drafting = active?.measure === 'length' && !readOnly
  // The sheet whose missing scale stopped a run, so the message shows until the scale is set or the sheet changes.
  const [needScale, setNeedScale] = useState<string | null>(null)
  const showNeedScale = drafting && !ftPerPt && needScale === sheetId

  // Undo: the inverse of each mark edit made here, newest last. An entry whose edit failed to save or that someone else
  // overtook no longer applies and is dropped.
  const undoStack = useRef<{ back: EstimateEdit; did: EstimateEdit }[]>([])
  useEffect(() => { undoStack.current = [] }, [data.version.id])
  function markEdit(e: EstimateEdit) {
    const back = inverse(data, e)
    if (back) undoStack.current.push({ back, did: e })
    edit(e)
  }
  function undo() {
    for (let u = undoStack.current.pop(); u; u = undoStack.current.pop()) if (stillApplies(data, u.back, u.did)) return edit(u.back)
  }

  // A new mark (a marker, or a finished run) for the active line, after the first-mark steps.
  function addMark(points: Pt[]) {
    if (!active || readOnly || !sheetId) return
    if (replacesTypedQuantity(active, data.marks.some((m) => m.line_id === active.id))
      && !confirm(`This line has a typed quantity of ${active.quantity}. Counting it on the drawings replaces that.`)) return
    // shortcut: two people giving two lines their first mark in the same seconds can pick the same colour; let the colour be changed by hand if that is ever seen.
    if (active.takeoff_style === null) edit({ type: 'line.update', id: active.id, patch: { takeoff_style: nextStyle(data.lines.map((l) => l.takeoff_style)) } })
    markEdit({ type: 'mark.add', mark: {
      id: crypto.randomUUID(), created_at: new Date().toISOString(), version_id: data.version.id, line_id: active.id, sheet_id: sheetId, points,
    } })
  }
  function place(p: Pt, e: { detail: number }) {
    if (!active || readOnly || !sheetId) return
    if (active.measure === 'count') return addMark([p])
    if (!ftPerPt) return setNeedScale(sheetId)
    if (e.detail >= 2) return finishRun()   // the double-click's first click already added this point
    setDraft({ lineId: active.id, sheetId, points: [...(draft?.points ?? []), p] })
    setHover(p)   // a finger has no hover: the feet so far show at the last point
  }
  function finishRun() {
    if (draft && draft.points.length >= 2) addMark(draft.points)
    setDraft(null); setHover(null)
  }
  const discardRun = () => { setDraft(null); setHover(null) }
  const removePoint = () => draft && setDraft({ ...draft, points: draft.points.slice(0, -1) })
  const cancelPicking = () => { setPicking(null); setHover(null) }

  // One listener for the whole tab, so the viewer never needs focus. Re-added each render, so it sees this render's state.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target
      if (t instanceof HTMLElement && (t.matches('input, textarea, select') || t.isContentEditable)) return
      if (e.altKey || document.querySelector('[role="dialog"]')) return
      if (e.ctrlKey || e.metaKey) {
        if (e.key.toLowerCase() === 'z' && !e.shiftKey && !readOnly) { e.preventDefault(); undo() }
        return
      }
      if (picking) { if (e.key === 'Escape') cancelPicking(); return }
      if (draft) {
        if (e.key === 'Enter') { e.preventDefault(); return finishRun() }
        if (e.key === 'Escape') return discardRun()
        if (e.key === 'Backspace') { e.preventDefault(); return removePoint() }
      }
      if (/^[1-9]$/.test(e.key)) {
        const row = rows.find((r) => r.key === Number(e.key))
        if (row) props.onActiveLine(row.lineId === active?.id ? null : row.lineId)
      } else if (e.key === 'Escape') {
        props.onActiveLine(null); setSelectedId(null)
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selected && !readOnly) {
        e.preventDefault(); markEdit({ type: 'mark.delete', id: selected }); setSelectedId(null)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const marks: MarkView[] = data.marks.filter((m) => m.sheet_id === sheetId && (!onlyActive || m.line_id === active?.id)).flatMap((m) => {
    const l = data.lines.find((x) => x.id === m.line_id)
    if (!l) return []
    const label = m.points.length > 1 ? `${l.description} run, ${roundToScale(polylineLength(m.points) * (ftPerPt ?? 0), 2)} ft` : `${l.description} marker`
    return [{ id: m.id, lineId: m.line_id, points: m.points, style: l.takeoff_style ?? 0, label, ...(l.measure === 'count' && lineDevice(l, items)) }]
  })
  // Only a mark on screen can be selected (and so deleted): Show only the active item may have hidden it.
  const selected = marks.some((m) => m.id === selectedId) ? selectedId : null
  const isDone = data.sheetStates.some((s) => s.sheet_id === sheetId && s.is_done)
  const walkRef = useWalkReference(sheet, ftPerPt, sheet ? (sheet.page_rotate + sheet.rotation) % 360 : 0, !!active || !!picking)
  function pick(p: Pt) {
    if (!picking) return
    if (!picking.length) return setPicking([p])
    setPicking(null); setPicked([picking[0], p]); setScaleOpen(true)
  }

  return (
    <div className="grid grid-cols-1 gap-3 min-h-[480px] lg:h-[calc(100dvh-16rem)] lg:grid-cols-[200px_minmax(0,1fr)_300px]">
      <div className="flex min-w-0 flex-col gap-2 lg:min-h-0">
        <ImportDialog data={data} readOnly={readOnly} />
        <SheetStrip data={data} signer={signer} currentId={sheet?.id ?? null} onSelect={choose} readOnly={readOnly}
          onDone={(id, done) => edit({ type: 'sheet.done', sheetId: id, done })} />
      </div>
      {sheet ? (
        <SheetViewer key={sheet.id} geom={geomOf(sheet)} images={sheet.images as unknown as SheetImages} imageUrl={imageUrl}
          rotation={sheet.rotation as Rotation}
          onTurn={() => edit({ type: 'sheet.rotate', id: sheet.id, rotation: ((sheet.rotation + 90) % 360) as Rotation })}
          onClickPage={picking ? pick : place} onMovePage={picking || draft ? setHover : undefined}
          toolbar={<>
            {walkRef.toggle}
            <label className="flex items-center gap-1 px-1 text-xs">
              <input type="checkbox" checked={isDone} disabled={readOnly}
                onChange={(e) => edit({ type: 'sheet.done', sheetId: sheet.id, done: e.target.checked })} /> Sheet done
            </label>
            {showNeedScale && <span role="status" className="px-2 text-xs text-amber-700">Set this sheet&apos;s scale before measuring on it.</span>}
            {/* Buttons as well as keys, for a tablet or phone (titles name the keys). */}
            {draft && <>
              <Button variant="ghost" size="sm" title="Enter" disabled={draft.points.length < 2} onClick={finishRun}>Finish run</Button>
              <Button variant="ghost" size="sm" title="Backspace" disabled={!draft.points.length} onClick={removePoint}>Remove point</Button>
              <Button variant="ghost" size="sm" title="Esc" onClick={discardRun}>Discard</Button>
            </>}
            {picking ? <>
              <span className="px-2 text-xs">Pick point {picking.length + 1} of 2</span>
              <Button variant="ghost" size="sm" title="Esc" onClick={cancelPicking}>Cancel</Button>
            </>
              : readOnly ? <span className={label ? 'px-2 text-xs' : 'px-2 text-xs text-amber-600'}>{label ?? 'No scale'}</span>
              : <Button variant="ghost" size="sm" className={label ? '' : showNeedScale ? 'text-amber-700 ring-2 ring-amber-500' : 'text-amber-600'}
                onClick={() => setScaleOpen(true)}>{label ?? 'No scale'}</Button>}
          </>}>
          {walkRef.layer}
          <MarksLayer marks={marks} selectedId={selected} readOnly={readOnly} turn={(sheet.page_rotate + sheet.rotation) % 360}
            draft={draft && { points: hover ? [...draft.points, hover] : draft.points, style: active?.takeoff_style ?? 0 }}
            onSelect={(id) => { setSelectedId(id); props.onActiveLine(data.marks.find((m) => m.id === id)?.line_id ?? null) }}
            onMove={(id, points) => markEdit({ type: 'mark.update', id, points })} />
          {draft && hover && ftPerPt ? (   // the draft's feet so far, by the pointer
            <text style={{ transform: `${at(hover).transform} rotate(-${(sheet.page_rotate + sheet.rotation) % 360}deg)` }} x={12} y={-10} fontSize={12} fontWeight={600} fill="#0f172a" stroke="white" strokeWidth={3}
              paintOrder="stroke">{roundToScale(polylineLength([...draft.points, hover]) * ftPerPt, 2).toFixed(2)} ft</text>
          ) : null}
          {picking?.length && hover ? (
            <line x1={picking[0][0]} y1={picking[0][1]} x2={hover[0]} y2={hover[1]} stroke="#d97706" strokeWidth={2}
              strokeLinecap="round" vectorEffect="non-scaling-stroke" />
          ) : null}
        </SheetViewer>
      ) : (
        <div className="flex h-[70dvh] min-h-[360px] min-w-0 items-center justify-center rounded-md border bg-muted p-4 lg:h-auto">
          <p className="max-w-md text-center text-sm text-muted-foreground">
            {readOnly ? 'No drawings on this version.'
              : 'No drawings yet. Add a PDF drawing set, pick the sheets you need, and count devices and measure cable on them.'}
          </p>
        </div>
      )}
      <Palette data={data} rows={rows} library={props.library} activeLineId={active?.id ?? null} onActive={props.onActiveLine}
        filter={filter} onFilter={setFilter} onlyActive={onlyActive} onOnlyActive={setOnlyActive} readOnly={readOnly}
        onAdd={(line, components) => { edit({ type: 'line.add', line, components }); props.onActiveLine(line.id) }}
        onLineStyle={(id, style) => edit({ type: 'line.update', id, patch: { device_style: style } })} />
      {walkRef.dialog}
      {/* Unmounted while picking, so no closing dialog's backdrop is left over the sheet to catch the first click. */}
      {sheet && !readOnly && !picking && (
        <ScaleDialog key={`scale-${sheet.id}`} open={scaleOpen} sheetName={sheet.name} ftPerPt={ftPerPt} userUnit={sheet.user_unit} picked={picked}
          runsOnSheet={data.marks.filter((m) => m.sheet_id === sheet.id && m.points.length > 1).length}
          onPickPoints={() => { setScaleOpen(false); setPicked(null); setHover(null); setPicking([]) }}
          onSave={(v) => { edit({ type: 'sheet.scale', sheetId: sheet.id, ftPerPt: v }); setScaleOpen(false); setPicked(null) }}
          onClose={() => { setScaleOpen(false); setPicked(null) }} />
      )}
    </div>
  )
}
