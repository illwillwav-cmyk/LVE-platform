'use client'

import { useQuery } from '@tanstack/react-query'
import { cn } from 'cn'
import { ChevronDown, ChevronLeft, MapPin, Plus } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { DeviceIcon } from '@/components/device-icon'
import { LoadError } from '@/components/load-error'
import { Button } from '@/components/ui/button'
import { TechSheet } from '@/components/tech/ui/sheet'
import { MonoId } from '@/components/ui/status-chip'
import type { Role } from '@/lib/auth'
import { deviceLabel, type DeviceStyle, type DeviceType } from '@/lib/device-types'
import { fetchJobPlans, pinCodes, pinColour, planPinsKey, TONE_COLOUR, type JobSheet, type PinKind, type PlanPin } from '@/lib/plans'
import { deviceWord, type PlanDevice } from '@/lib/plan-devices'
import { createClient } from '@/lib/supabase/client'
import { DeviceCard, DeviceDetails, deviceName, DeviceTitle } from './device-card'
import { DeviceList, DeviceOptions, hasStyles } from './device-layer'
import { KIND_WORD, PIN_GLYPH } from './pin-layer'
import { filterPins, KindFilter, PinList, Segmented, type PinFilter } from './pin-list'
import { PlanViewer } from './plan-viewer'
import { SheetMenu } from './sheet-menu'
import { SheetStrip } from './sheet-strip'

// A page point on the sheet, the kind chosen, and for a device its type and style (picked before the tap).
export type DropDevice = { type: DeviceType; style: DeviceStyle | null }
export type DropAt = { sheet: JobSheet; x: number; y: number; kind: PinKind; device?: DropDevice }
// "dome camera", "PTZ camera", "keypad reader": the device word mid-sentence.
const midWord = (d: DropDevice) => deviceWord({ device_type: d.type, device_style: d.style }).replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase())

const KIND_HINT: Record<PinKind, string> = { task: 'Work to do', problem: 'Something’s wrong', photo: 'Document it', rfi: 'Link an RFI', device: 'Mark a device' }

// A job's Plans: a head row (sheet, pin count, sheet menu, uploads, Drop a pin), then the sheets rail with the layers, the
// plan with its pins and the takeoff's devices (the Devices layer, read only, no money) under a kind toolbar, and the pin
// list beside it when PlansView itself is 896 px wide or more (a container query: /field and /my put it in narrow columns
// on wide screens); narrower, a Plan / List toggle and a floating + Pin. + Pin (or P) asks the kind, then a tap on the plan
// places it. Read only (closed job, View as, no permission), no onDropPin or no `kinds`: no + Pin. `moving`: that pin is
// dragged (or a tap on the plan puts it) to a new spot.
// Office and supervisors (leads: plans_editable) on a writable job get the sheet menu and `uploads` (the caller passes
// the importer, so /my never loads it). The phone + Pin stays 1rem above the screen bottom, or `--pin-fab-bottom` (clear of bottom bars).
// `fill` (the office job page): the workspace fills its parent's height instead of a height of its own, edge to edge.
// `inspect` (office only): while PlansView is 896 px wide or more, a chosen pin or device shows in a details panel under
// the list instead of a dialog; `inspect` renders a pin there.
type Props = {
  jobId: string; estimateId: string | null; role: Role | null; readOnly: boolean
  kinds?: PinKind[]; onDropPin?: (at: DropAt) => void; onOpenPin?: (pin: PlanPin) => void; uploads?: ReactNode
  moving?: PlanPin | null; onMoved?: (pin: PlanPin, x: number, y: number) => void; onCancelMove?: () => void
  initialSheetId?: string   // a deep-linked pin's sheet
  fill?: boolean; inspect?: (pin: PlanPin) => ReactNode
}

// Whether the element is at least `min` px wide (the panel needs the @4xl layout, which is the same width).
function useWide(ref: RefObject<HTMLElement | null>, min: number): boolean {
  const [wide, setWide] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setWide(e.contentRect.width >= min))
    ro.observe(el)
    return () => ro.disconnect()
  }, [ref, min])
  return wide
}

// P starts Drop a pin, unless the key is typed into a field or a dialog is open.
export function isDropShortcut(e: Pick<KeyboardEvent, 'key' | 'metaKey' | 'ctrlKey' | 'altKey'> & { target: EventTarget | null }, dialogOpen: boolean): boolean {
  if (e.key.toLowerCase() !== 'p' || e.metaKey || e.ctrlKey || e.altKey || dialogOpen) return false
  const t = e.target as (Partial<HTMLElement> & { closest?: (s: string) => Element | null }) | null
  return !(t?.isContentEditable || t?.closest?.('input, textarea, select'))
}

export function PlansView({ uploads, fill = false, ...props }: Props) {
  const canEditSheets = !props.readOnly && (props.role === 'office' || props.role === 'supervisor')
  const root = useRef<HTMLDivElement>(null)
  const wide = useWide(root, 896)
  return (
    <div ref={root} className={cn('@container flex min-w-0 flex-col', fill ? 'h-full min-h-0' : 'gap-3')}>
      <Sheets {...props} uploads={canEditSheets ? uploads : undefined} canEditSheets={canEditSheets} fill={fill} panel={!!props.inspect && wide} />
    </div>
  )
}

const LEGEND: [string, string][] = [
  ['To do', TONE_COLOUR.todo], ['In progress', TONE_COLOUR.prog], ['Blocked', TONE_COLOUR.block], ['Done', TONE_COLOUR.done],
  ['RFI', TONE_COLOUR.scheduled], ['Photo', TONE_COLOUR.photo], ['Device', TONE_COLOUR.navy],
]

function Sheets({ jobId, estimateId, role, readOnly, kinds = [], onDropPin, onOpenPin, moving = null, onMoved, onCancelMove, canEditSheets, initialSheetId, uploads, fill, panel, inspect }:
  Omit<Props, 'fill'> & { canEditSheets: boolean; fill: boolean; panel: boolean }) {
  const load = useQuery({ queryKey: planPinsKey(jobId), queryFn: () => fetchJobPlans(createClient(), jobId, role), refetchInterval: 30_000 })   // others' pins
  const [chosen, setChosen] = useState<string | null>(null)
  const [pickingSheet, setPickingSheet] = useState(false)   // below @xl: the Sheets list in a sheet
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [filter, setFilter] = useState<PinFilter>({ kind: 'all', status: 'all' })
  const [pane, setPane] = useState<'plan' | 'list'>('plan')
  const [choosing, setChoosing] = useState(false)
  const [placing, setPlacing] = useState<PinKind | null>(null)
  const [devStep, setDevStep] = useState<'type' | DeviceType | null>(null)   // + Pin → Device: the type grid, or that type's styles
  const [dropDevice, setDropDevice] = useState<DropDevice | null>(null)
  const [showPins, setShowPins] = useState(true)
  const [showDevices, setShowDevices] = useState(true)
  const [labels, setLabels] = useState(true)
  const [openDevice, setOpenDevice] = useState<PlanDevice | null>(null)
  const writable = !readOnly && !!onDropPin && kinds.length > 0
  const sheets = load.data?.sheets ?? []
  // A pin being moved is on its own sheet.
  const sheet = sheets.find((s) => s.id === (moving?.sheet_id ?? chosen ?? initialSheetId)) ?? sheets[0] ?? null
  const busy = !!placing || !!moving
  const canDrop = writable && !!sheet && !sheet.archived   // an archived sheet is superseded: its pins show, new ones go elsewhere

  useEffect(() => {
    if (!placing && !moving) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { setPlacing(null); onCancelMove?.() } }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [placing, moving, onCancelMove])
  useEffect(() => {
    if (!canDrop || busy || choosing) return
    const onKey = (e: KeyboardEvent) => { if (isDropShortcut(e, !!document.querySelector('[role="dialog"]'))) { e.preventDefault(); setChoosing(true) } }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [canDrop, busy, choosing])

  if (load.isError) return <LoadError what="the plans" onRetry={() => load.refetch()} />
  if (!load.data) return <p role="status" className="p-4 text-sm text-ink-muted">Loading plans…</p>
  const { pins, devices } = load.data
  const codes = pinCodes(pins)   // over the whole job, so a code is the same on every sheet
  const onSheet = sheet ? pins.filter((p) => p.sheet_id === sheet.id) : []
  const takeoffHere = sheet ? devices.filter((d) => d.job_sheet_id === sheet.id) : []
  // The Devices switch hides dropped devices too; a kind filter other than Devices hides the takeoff's.
  const devicesHere = showDevices && (filter.kind === 'all' || filter.kind === 'device') ? takeoffHere : []
  const listed = onSheet.filter((p) => showDevices || p.kind !== 'device')
  const shown = filterPins(listed, filter)
  const live = moving && (pins.find((p) => p.id === moving.id) ?? moving)
  // The Pins switch hides the markers of everything but devices (the list stays); a filter or the switch never hides the pin being moved.
  const marked = showPins ? shown : shown.filter((p) => p.kind === 'device')
  const onPlan = live && !marked.some((p) => p.id === live.id) ? [...marked, live] : marked
  const select = (pin: PlanPin) => { setSelectedId(pin.id); setOpenDevice(null); if (!panel) onOpenPin?.(pin) }
  const selectDevice = (d: PlanDevice) => { setSelectedId(d.mark_id); setOpenDevice(d) }
  const place = (kind: PinKind) => { setChoosing(false); setDevStep(null); setPane('plan'); setPlacing(kind) }
  const placeDevice = (d: DropDevice) => { setDropDevice(d); setShowDevices(true); place('device') }
  const pickSheet = (id: string) => { setChosen(id); setSelectedId(null); setOpenDevice(null); setPlacing(null); onCancelMove?.(); setFilter((f) => ({ ...f, status: 'all' })) }
  const sheetName = sheet && (sheet.sheet_number || `Page ${sheet.page_no}`)
  const layers = (Row: typeof Layer) => (
    <>
      <Row on={showPins} onChange={setShowPins} icon={<MapPin aria-hidden className="size-3.5" />}>Pins</Row>
      <Row on={showDevices} onChange={(on) => { setShowDevices(on); if (!on) setOpenDevice(null) }} icon={<DeviceIcon type="camera" style={null} size={14} />}>Devices</Row>
      <Row on={labels} onChange={setLabels}>Labels</Row>
    </>
  )
  const selectedPin = panel && !openDevice ? pins.find((p) => p.id === selectedId) : undefined

  return (
    <>
      {/* The head row is always first, with `uploads` in the same place, so the first sheet of an upload to an empty job does not remount (and close) the importer. */}
      <div className={cn('flex min-h-11 flex-wrap items-center gap-2', fill && 'lg:px-4 lg:py-2.5')}>
        {sheet && (
          <>
            <MonoId className="max-md:h-7 max-md:text-base">{sheetName}</MonoId>
            <h2 className="min-w-0 truncate text-lg font-semibold tracking-[-.01em] text-ink">{sheet.title || 'Untitled'}</h2>
            <span className="text-xs text-ink-muted max-md:text-base">{shown.length} of {onSheet.length} pins</span>
            {canEditSheets && <SheetMenu jobId={jobId} sheets={sheets} sheet={sheet} />}
          </>
        )}
        <span className="flex-1" />
        {sheet && <div role="group" aria-label="Layers" className="flex flex-wrap gap-1 @4xl:hidden">{layers(Layer)}</div>}
        {uploads}
        {canDrop && !busy && (
          <Button aria-label="Drop a pin" className="hidden bg-brand-red text-white hover:bg-brand-red/90 pointer-coarse:min-h-11 @4xl:inline-flex" onClick={() => setChoosing(true)}>
            <Plus /> Drop a pin <kbd aria-hidden className="rounded bg-white/20 px-1 font-mono text-[11px]">P</kbd>
          </Button>
        )}
      </div>
      {!sheet ? (
        <p className="rounded-xl border border-line bg-surface p-6 text-center text-sm text-ink-muted shadow-card">No drawings on this job yet.</p>
      ) : (
    <div className={cn('grid min-h-[480px] grid-cols-1 gap-3 @4xl:grid-cols-[200px_minmax(0,1fr)_330px] @4xl:gap-0 @4xl:overflow-hidden @4xl:border-line @4xl:bg-surface',
      fill ? 'lg:@max-4xl:px-4 lg:@max-4xl:pb-4 @4xl:min-h-0 @4xl:flex-1 @4xl:border-t' : '@4xl:h-[calc(100dvh-29rem)] @4xl:rounded-xl @4xl:border @4xl:shadow-card')}>
      {/* Narrower than 576 px: one 44 px sheet chip that opens the list in a sheet (the plan keeps the screen). */}
      <button type="button" onClick={() => setPickingSheet(true)} aria-haspopup="dialog"
        className="flex min-h-11 items-center gap-2 rounded-xl border border-line bg-surface px-3 text-left text-base font-semibold shadow-card @xl:hidden">
        <MonoId className="h-7 px-2.5 text-base">{sheetName}</MonoId>
        <span className="min-w-0 flex-1 truncate">{sheet.title || 'Untitled'}</span>
        <ChevronDown className="size-5 shrink-0 text-ink-muted" aria-hidden />
      </button>
      <div className="hidden min-w-0 @xl:block @4xl:flex @4xl:min-h-0 @4xl:flex-col @4xl:gap-2 @4xl:border-r @4xl:border-line @4xl:bg-page @4xl:p-3">
        <SheetStrip sheets={sheets} pins={pins} currentId={sheet.id} onSelect={pickSheet} estimateId={estimateId} />
        <div role="group" aria-label="Layers" className="hidden shrink-0 flex-col gap-0.5 @4xl:flex">
          <p className="px-1 pt-1.5 pb-0.5 text-[11px] font-semibold tracking-[.06em] text-ink-muted uppercase">Layers</p>
          {layers(LayerRow)}
        </div>
      </div>
      <TechSheet open={pickingSheet} onOpenChange={setPickingSheet} title="Sheets">
        <SheetStrip sheets={sheets} pins={pins} currentId={sheet.id} onSelect={(id) => { pickSheet(id); setPickingSheet(false) }} estimateId={estimateId} column />
      </TechSheet>

      <Segmented label="Show" value={pane} onChange={setPane} className="@4xl:hidden"
        options={[{ id: 'plan', label: 'Plan' }, { id: 'list', label: `List (${shown.length + devicesHere.length})` }]} />

      <div className={cn('relative flex min-h-0 min-w-0 flex-col gap-2 @4xl:gap-0 @4xl:bg-[#e9edf3]', pane === 'list' && 'hidden @4xl:flex')}>
        <div className="hidden min-h-12 flex-wrap items-center gap-2 border-b border-line bg-white/70 px-3 py-2 @4xl:flex">
          <KindFilter pins={listed} filter={filter} onFilter={setFilter} takeoffDevices={showDevices ? takeoffHere.length : 0} className="max-w-full overflow-x-auto" />
        </div>
        {busy && (
          <div role="status" className="flex min-h-11 items-center gap-2 rounded-lg bg-navy-50 px-3 py-1.5 text-sm text-ink max-md:text-base @4xl:rounded-none">
            {placing === 'device' && dropDevice ? `Tap the plan where the ${midWord(dropDevice)} goes.`
              : placing ? `Tap the plan where the ${KIND_WORD[placing].toLowerCase()} pin goes.` : 'Drag the pin, or tap the plan where it goes.'}
            <Button size="sm" variant="ghost" className="ml-auto max-lg:min-h-11 pointer-coarse:min-h-11" onClick={() => { setPlacing(null); onCancelMove?.() }}>Cancel</Button>
          </div>
        )}
        <div className={cn('relative grid min-h-0 flex-1 rounded-md [&>div]:bg-[#e9edf3] @max-4xl:h-[var(--plan-h,70dvh)] @max-4xl:min-h-[360px] @max-4xl:flex-none @4xl:rounded-none @4xl:[&>div]:rounded-none @4xl:[&>div]:ring-0',
          busy && 'ring-2 ring-brand-red ring-offset-2 @4xl:ring-inset @4xl:ring-offset-0')}>
          <PlanViewer key={sheet.id} sheet={sheet} estimateId={estimateId} pins={onPlan} codes={codes} selectedId={moving?.id ?? selectedId}
            placing={busy} onSelect={select} movingId={moving?.id ?? null} onMoved={onMoved}
            devices={devicesHere} labels={labels} onSelectDevice={selectDevice}
            onClickPage={placing ? ([x, y]) => { setPlacing(null); onDropPin?.({ sheet, x, y, kind: placing, ...(placing === 'device' && dropDevice ? { device: dropDevice } : {}) }) }
              : live ? ([x, y]) => onMoved?.(live, x, y) : undefined} />
          <ul aria-label="Legend" className="pointer-events-none absolute bottom-3 left-3 hidden max-w-[calc(100%-1.5rem)] flex-wrap gap-x-3 gap-y-1 rounded-[9px] border border-line bg-white/95 px-2.5 py-1.5 text-xs text-ink2 shadow-card md:flex">
            {LEGEND.map(([word, colour]) => <li key={word} className="flex items-center gap-1.5"><i aria-hidden className="size-2 rounded-full" style={{ background: colour }} />{word}</li>)}
          </ul>
        </div>
        {canDrop && !busy && (
          // Sticky in the plan's own column: over the plan's corner, and kept above the bottom bars only while the plan is on screen.
          <Button aria-label="Drop a pin" onClick={() => setChoosing(true)}
            className="sticky bottom-[var(--office-fab,calc(var(--pin-fab-bottom,1rem)+env(safe-area-inset-bottom)))] z-30 -mt-[4.25rem] mr-3 mb-3 size-14 self-end rounded-full bg-brand-red text-white shadow-pop hover:bg-brand-red/90 @4xl:hidden">
            <Plus className="size-6" />
          </Button>
        )}
        {choosing && (
          <TechSheet open onOpenChange={(o) => { if (!o) { setChoosing(false); setDevStep(null) } }}
            title={
              <span className="flex items-center gap-1">
                {devStep && (
                  <Button variant="ghost" size="icon" aria-label="Back" className="-ml-2 size-11" onClick={() => setDevStep(devStep === 'type' ? null : 'type')}>
                    <ChevronLeft />
                  </Button>
                )}
                {devStep === null ? 'Drop a pin' : devStep === 'type' ? 'Device type' : `${deviceLabel(devStep)} style`}
              </span>
            }>
            {devStep ? (
              <DeviceOptions type={devStep === 'type' ? null : devStep}
                onType={(t) => (hasStyles(t) ? setDevStep(t) : placeDevice({ type: t, style: null }))}
                onStyle={(st) => devStep !== 'type' && placeDevice({ type: devStep, style: st })} />
            ) : (
            <div role="group" aria-label="Pin kind" className="grid grid-cols-2 gap-2">
              {kinds.map((k) => {
                const Glyph = PIN_GLYPH[k]
                return (
                  <button key={k} type="button" onClick={() => (k === 'device' ? setDevStep('type') : place(k))}
                    className="flex min-h-[76px] items-center gap-2.5 rounded-xl border border-line bg-surface p-3 text-left hover:bg-sunken">
                    <span aria-hidden className={cn('grid size-9 shrink-0 place-items-center text-white', k === 'problem' ? 'rounded-[5px]' : k === 'photo' ? 'rounded-md' : 'rounded-full')}
                      style={{ background: pinColour({ kind: k, status: k === 'problem' ? 'open' : null }) }}>
                      <Glyph className="size-4" strokeWidth={2.75} />
                    </span>
                    <span className="flex flex-col text-base font-semibold text-ink">{KIND_WORD[k]}<small className="text-base font-normal text-ink-muted">{KIND_HINT[k]}</small></span>
                  </button>
                )
              })}
            </div>
            )}
          </TechSheet>
        )}
      </div>

      <div className={cn('min-h-0 min-w-0 flex-col gap-3 @4xl:gap-0 @4xl:border-l @4xl:border-line', !panel && '[&>:first-child]:flex-1', pane === 'plan' ? 'hidden @4xl:flex' : 'flex')}>
        <PinList pins={listed} codes={codes} filter={filter} onFilter={setFilter} hideKindAt4xl className={panel ? '@4xl:max-h-[300px] @4xl:shrink-0' : undefined}
          selectedId={selectedId} onSelect={select} takeoffDevices={showDevices ? takeoffHere.length : 0} />
        {devicesHere.length > 0 && <DeviceList devices={devicesHere} selectedId={selectedId} onSelect={selectDevice} />}
        {panel && (
          <div aria-live="polite" className="hidden min-h-0 flex-1 flex-col gap-3 overflow-y-auto border-t border-line px-4 py-3.5 @4xl:flex">
            {openDevice ? (
              <section aria-label={deviceName(openDevice)} className="flex flex-col gap-3 text-sm">
                <h3 className="flex items-start gap-2.5 text-base font-semibold text-ink"><DeviceTitle device={openDevice} /></h3>
                <DeviceDetails device={openDevice} sheet={sheetName ?? undefined} />
              </section>
            ) : selectedPin ? inspect?.(selectedPin) : (
              <p className="text-sm text-ink-muted">{canDrop && onSheet.length === 0 ? 'Drop a pin to mark work, a problem or a photo.' : 'Select a pin or a device on the plan.'}</p>
            )}
          </div>
        )}
      </div>
      {openDevice && !panel && (
        <DeviceCard device={openDevice} sheet={sheetName ?? undefined} onClose={() => { setOpenDevice(null); setSelectedId(null) }} />
      )}
    </div>
      )}
    </>
  )
}

// A layer's on/off switch: a chip in the head row while Plans is narrow.
function Layer({ on, onChange, icon, children }: { on: boolean; onChange: (on: boolean) => void; icon?: ReactNode; children: ReactNode }) {
  return (
    <button type="button" role="switch" aria-checked={on} onClick={() => onChange(!on)}
      className="inline-flex min-h-8 items-center gap-1.5 rounded-md border border-line px-2 text-xs font-semibold text-ink-muted max-lg:min-h-11 max-md:text-base pointer-coarse:min-h-11 aria-checked:border-navy-100 aria-checked:bg-navy-50 aria-checked:text-navy">
      {icon}{children}
    </button>
  )
}

// The same switch as a row of the rail (the mockup's .lyr with its 28 x 16 track), while Plans is wide.
function LayerRow({ on, onChange, icon, children }: { on: boolean; onChange: (on: boolean) => void; icon?: ReactNode; children: ReactNode }) {
  return (
    <button type="button" role="switch" aria-checked={on} onClick={() => onChange(!on)}
      className="group flex min-h-[34px] w-full items-center gap-2.5 rounded-[7px] px-1.5 text-left text-[13px] text-ink hover:bg-surface pointer-coarse:min-h-11">
      <span className="grid w-3.5 place-items-center text-ink-muted">{icon}</span>{children}
      <span aria-hidden className="relative ml-auto h-4 w-7 shrink-0 rounded-full bg-[#cfd4dc] transition-colors group-aria-checked:bg-navy after:absolute after:top-0.5 after:left-0.5 after:size-3 after:rounded-full after:bg-white after:shadow-sm after:transition-transform group-aria-checked:after:translate-x-3" />
    </button>
  )
}
