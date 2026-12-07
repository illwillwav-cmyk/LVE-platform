'use client'

import { Camera, Cctv, Check, QuestionMark, TriangleAlert, type LucideIcon } from 'lucide-react'
import { useRef, useState, type PointerEvent } from 'react'
import { DeviceMarker } from '@/components/device-icon'
import { pinColour, pinLabel, pinStatusWord, type PinKind, type PlanPin } from '@/lib/plans'

export const PIN_GLYPH: Record<PinKind, LucideIcon> = { task: Check, problem: TriangleAlert, photo: Camera, rfi: QuestionMark, device: Cctv }
export const KIND_WORD: Record<PinKind, string> = { task: 'Task', problem: 'Problem', photo: 'Photo', rfi: 'RFI', device: 'Device' }

// Inside the viewer's overlay group (page space, y up): put the pin at its page point, cancel the zoom (--k = 1/zoom, so a pin
// is the same size on screen at any zoom), un-flip y, and turn back the sheet's turn so the glyph stays upright.
export const pinTransform = (x: number, y: number, turn: number) =>
  `translate(${x}px, ${y}px) scale(var(--k), calc(-1 * var(--k))) rotate(${-turn}deg)`

// Drawn 32 px across (the problem diamond 36), with a 44 px invisible hit area for a finger.
function Shape({ kind, fill }: { kind: PinKind; fill: string }) {
  const p = { fill, stroke: 'white', strokeWidth: 2.5, style: { filter: 'drop-shadow(0 1px 2px rgb(13 17 23 / 0.35))' } }
  if (kind === 'problem') return <polygon points="0,-18 18,0 0,18 -18,0" strokeLinejoin="round" {...p} />
  if (kind === 'photo') return <rect x={-16} y={-16} width={32} height={32} rx={7} {...p} />
  return <circle r={16} {...p} />
}

export function PinLayer({ pins, codes, turn, selectedId, placing, onSelect, movingId = null, onMoved, labels = true }: {
  pins: PlanPin[]; codes: Map<string, string>; turn: number; selectedId: string | null
  labels?: boolean   // the codes beside the pins (the Labels switch)
  placing: boolean   // while a new pin is being placed (or one moved), clicks go through the pins to the sheet
  onSelect: (pin: PlanPin) => void
  movingId?: string | null; onMoved?: (pin: PlanPin, x: number, y: number) => void   // the pin being moved is dragged
}) {
  const root = useRef<SVGGElement>(null)
  const [drag, setDrag] = useState<{ id: string; x: number; y: number } | null>(null)
  const last = useRef(drag)   // the newest point: a pointer up can come before the last move has rendered
  const dragTo = (d: typeof drag) => { last.current = d; setDrag(d) }
  const dropped = useRef(false)   // the click that ends a drag is not an open (move mode is over by then)
  // This group sits in page space under the viewer's matrix, so the inverse of its screen matrix gives the page point.
  const toPage = (e: PointerEvent) => {
    const m = root.current?.getScreenCTM()
    return m ? new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse()) : null
  }
  const at = (pin: PlanPin) => (drag?.id === pin.id ? drag : pin)
  const chosen = pins.find((p) => p.id === selectedId)
  return (
    <g ref={root}>
      {pins.map((pin) => {
        const code = codes.get(pin.id) ?? '', selected = pin.id === selectedId, moving = pin.id === movingId
        const open = () => onSelect(pin)
        const { x, y } = at(pin)
        return (
          <g key={pin.id} data-pin-id={pin.id} role="button" tabIndex={placing && !moving ? -1 : 0} aria-pressed={selected}
            aria-label={`${KIND_WORD[pin.kind]} ${code}: ${pinLabel(pin)}, ${pinStatusWord(pin)}`}
            className={moving ? 'pointer-events-auto cursor-move outline-none' : placing ? undefined : 'pointer-events-auto cursor-pointer outline-none'}
            style={{ transform: pinTransform(x, y, turn) }}
            onPointerDown={(e) => {
              e.stopPropagation()   // not a pan of the sheet
              if (!moving) return
              e.currentTarget.setPointerCapture(e.pointerId)
              dragTo({ id: pin.id, x: pin.x, y: pin.y })
            }}
            onPointerMove={(e) => { const p = last.current?.id === pin.id && toPage(e); if (p) dragTo({ id: pin.id, x: p.x, y: p.y }) }}
            onPointerUp={() => {
              const d = last.current
              if (d?.id !== pin.id) return
              dragTo(null); dropped.current = true
              if (d.x !== pin.x || d.y !== pin.y) onMoved?.(pin, d.x, d.y)
            }}
            onPointerCancel={() => dragTo(null)}
            onClick={(e) => { e.stopPropagation(); if (!moving && !dropped.current) open(); dropped.current = false }}
            onKeyDown={(e) => { if (!moving && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); open() } }}>
            <circle r={22} fill="transparent" />
            <Mark pin={pin} code={labels ? code : ''} selected={selected} />
          </g>
        )
      })}
      {/* the selected pin drawn again on top of its neighbours (a copy, so tab order and focus stay put) */}
      {chosen && (
        <g aria-hidden style={{ transform: pinTransform(at(chosen).x, at(chosen).y, turn) }}>
          <Mark pin={chosen} code={labels ? codes.get(chosen.id) ?? '' : ''} selected />
        </g>
      )}
    </g>
  )
}

function Mark({ pin, code, selected }: { pin: PlanPin; code: string; selected: boolean }) {
  const Glyph = PIN_GLYPH[pin.kind]
  // A dropped device: the same navy marker as the takeoff's devices (device-layer), its label in the chip.
  if (pin.kind === 'device') return (
    <g style={selected ? { transform: 'scale(1.18)' } : undefined}>
      {selected && <circle r={21} fill="none" stroke="var(--navy)" strokeWidth={3} />}
      <DeviceMarker type={pin.device_type} style={pin.device_style} fill="var(--navy)" label={code || undefined} />
    </g>
  )
  return (
    <>
      <g style={selected ? { transform: 'scale(1.18)' } : undefined}>
        {selected && <circle r={21} fill="none" stroke="var(--navy)" strokeWidth={3} />}
        <Shape kind={pin.kind} fill={pinColour(pin)} />
        <Glyph x={-9} y={-9} width={18} height={18} color="white" strokeWidth={2.75} aria-hidden />
      </g>
      {code && (
        <text x={selected ? 26 : 22} y={4} fontSize={11} fontWeight={600} fontFamily="var(--font-geist-mono), monospace"
          fill={selected ? 'var(--navy)' : 'var(--ink)'} stroke="white" strokeWidth={3} paintOrder="stroke">{code}</text>
      )}
    </>
  )
}
