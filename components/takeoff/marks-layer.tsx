'use client'

import { useRef, useState, type JSX } from 'react'
import { DeviceMarker } from '@/components/device-icon'
import type { DeviceStyle, DeviceType } from '@/lib/device-types'
import type { Pt } from '@/lib/takeoff/geometry'
import { styleOf } from '@/lib/takeoff/style'

// Marks on a sheet, drawn inside the viewer's overlay group (page space, y up). Takes no EstimateData and no money, so
// stage 3 can reuse it for a tech.
// label = the mark's aria-label, built by the parent. deviceType: the line's (else its item's) type; a marker then draws its icon.
export interface MarkView { id: string; lineId: string; points: Pt[]; style: number; label: string; deviceType?: DeviceType | null; deviceStyle?: DeviceStyle | null }

// A symbol in a 16 px box centred on 0,0 (y down), with a white outline so it reads on black linework. A typed line's marker
// is its device icon in a 32 px marker of the line's colour instead.
export function MarkSymbol({ style, deviceType, deviceStyle = null }: { style: number | null; deviceType?: DeviceType | null; deviceStyle?: DeviceStyle | null }) {
  if (deviceType) return <DeviceMarker type={deviceType} style={deviceStyle} fill={style === null ? '#9ca3af' : styleOf(style).colour} />
  if (style === null) return <circle r={6} fill="none" stroke="#9ca3af" strokeWidth={2} />
  const { colour, shape } = styleOf(style)
  const p = { fill: colour, stroke: 'white', strokeWidth: 2, paintOrder: 'stroke' as const }
  switch (shape) {
    case 'square': return <rect x={-6} y={-6} width={12} height={12} {...p} />
    case 'triangle': return <polygon points="0,-7 7,6 -7,6" {...p} />
    case 'diamond': return <polygon points="0,-7 7,0 0,7 -7,0" {...p} />
    case 'cross': return <polygon points="-2.5,-7 2.5,-7 2.5,-2.5 7,-2.5 7,2.5 2.5,2.5 2.5,7 -2.5,7 -2.5,2.5 -7,2.5 -7,-2.5 -2.5,-2.5" {...p} />
    case 'star': return <polygon points="0,-7 2,-2.5 7,-2.5 3,1 4.5,6.5 0,3.5 -4.5,6.5 -3,1 -7,-2.5 -2,-2.5" {...p} />
    default: return <circle r={6} {...p} />
  }
}

export const at = ([x, y]: Pt) => ({ transform: `translate(${x}px, ${y}px) scale(var(--k), calc(-1 * var(--k)))` })   // the overlay flips y; this un-flips the symbol
const round2 = (x: number) => Math.round(x * 100) / 100
const DRAG_PX = 4

export function MarksLayer(props: {
  marks: MarkView[]; selectedId: string | null; draft: { points: Pt[]; style: number } | null; readOnly: boolean
  turn?: number   // the sheet's turn (page_rotate + rotation), turned back so a device glyph stays upright
  onSelect: (id: string) => void; onMove: (id: string, points: Pt[]) => void
}): JSX.Element {
  const root = useRef<SVGGElement>(null)
  const drag = useRef<{ id: string; index: number | null; pointer: number; start: Pt; points: Pt[]; x: number; y: number; moved: boolean } | null>(null)
  const [moving, setMoving] = useState<{ id: string; points: Pt[] } | null>(null)

  // The page point under the pointer, through the overlay's own matrix (whatever the zoom, pan or turn).
  const pagePoint = (e: { clientX: number; clientY: number }): Pt => {
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(root.current!.getScreenCTM()!.inverse())
    return [p.x, p.y]
  }
  // The dragged mark's points with the pointer at e.
  const dragged = (d: NonNullable<typeof drag.current>, e: { clientX: number; clientY: number }): Pt[] => {
    const [x, y] = pagePoint(e), dx = x - d.start[0], dy = y - d.start[1]
    return d.points.map(([px, py], i): Pt => d.index === null || d.index === i ? [round2(px + dx), round2(py + dy)] : [px, py])
  }

  return (
    <g ref={root}>
      {props.marks.map((m) => {
        const points = moving?.id === m.id ? moving.points : m.points, selected = m.id === props.selectedId
        const { colour } = styleOf(m.style), run = points.length > 1
        const named = { 'data-mark-id': m.id, 'aria-label': m.label, role: 'img' }   // on the marker's group, or on the run's line
        return (
          // While a run is drawn, marks let clicks through to the sheet: a run often ends on a device, and selecting it would
          // switch the active line and drop the run.
          <g key={m.id} {...(run ? {} : named)} className={props.draft ? undefined : 'pointer-events-auto cursor-pointer'}
            onPointerDown={(e) => {
              e.stopPropagation()   // not a pan of the sheet
              // A marker drags whole; a run only by one of its point handles.
              const handle = (e.target as Element).getAttribute('data-handle'), index = handle === null ? null : Number(handle)
              if (!selected || props.readOnly || e.button !== 0 || (run && index === null)) return
              e.currentTarget.setPointerCapture(e.pointerId)
              drag.current = { id: m.id, index, pointer: e.pointerId, start: pagePoint(e), points: m.points, x: e.clientX, y: e.clientY, moved: false }
            }}
            onPointerMove={(e) => {
              const d = drag.current
              if (!d || d.pointer !== e.pointerId) return
              if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < DRAG_PX) return
              d.moved = true
              setMoving({ id: d.id, points: dragged(d, e) })
            }}
            onPointerUp={(e) => {
              const d = drag.current
              if (!d || d.pointer !== e.pointerId) return
              drag.current = null
              if (d.moved) props.onMove(d.id, dragged(d, e))   // from the release itself: the last move may not have drawn yet
              setMoving(null)
            }}
            onPointerCancel={() => { drag.current = null; setMoving(null) }}
            onClick={(e) => { e.stopPropagation(); props.onSelect(m.id) }}   // not a new mark on the sheet
          >
            {run ? (<>
              <polyline {...named} points={points.join(' ')} fill="none" stroke={colour} strokeWidth={selected ? 5 : 3} strokeLinecap="round"
                strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
              <g style={at(points[0])}><MarkSymbol style={m.style} /></g>
              {selected && !props.readOnly && points.map((p, i) => (
                <rect key={i} data-handle={i} x={-5} y={-5} width={10} height={10} fill="white" stroke="#0f172a" strokeWidth={2}
                  className="cursor-move" style={at(p)} />
              ))}
            </>) : (
              m.deviceType ? (
                <g style={{ transform: `${at(points[0]).transform} rotate(-${props.turn ?? 0}deg)` }}>
                  {selected && <circle r={19} fill="none" stroke="#0f172a" strokeWidth={2} />}
                  <MarkSymbol style={m.style} deviceType={m.deviceType} deviceStyle={m.deviceStyle} />
                </g>
              ) : (
                <g style={at(points[0])}>
                  {selected && <circle r={11} fill="none" stroke="#0f172a" strokeWidth={2} />}
                  <MarkSymbol style={m.style} />
                </g>
              )
            )}
          </g>
        )
      })}
      {props.draft && props.draft.points.length > 1 && (
        <polyline points={props.draft.points.join(' ')} fill="none" stroke={styleOf(props.draft.style).colour} strokeWidth={3}
          strokeDasharray="6 4" vectorEffect="non-scaling-stroke" />
      )}
    </g>
  )
}
