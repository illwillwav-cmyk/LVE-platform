'use client'

import { Camera, MessageCircleQuestion, StickyNote, type LucideIcon } from 'lucide-react'
import { useRef, useState, type PointerEvent, type RefObject } from 'react'
import { DeviceMarker } from '@/components/device-icon'
import { pinTransform } from '@/components/plans/pin-layer'
import type { DeviceStyle, DeviceType } from '@/lib/device-types'
import type { Pt } from '@/lib/takeoff/geometry'
import {
  arrowPath, cableFeet, cloudPath, coneAngle, coneFromHandle, coneTip, defaultRange, wedgePath, type MarkKind, type WalkMark,
} from '@/lib/walk-prints'

// A walk print's markup inside the sheet viewer's overlay group (page space, y up): view cones under everything, then
// cable runs and freehand, then pins on top at screen size (pinTransform). The walk page edits through it; the estimate's
// takeoff shows it read only (the reference layer). No money.
export const CABLE_COLOUR = '#ea580c'
const CONE_FILL = 'rgb(37 99 235 / 0.16)', CONE_EDGE = 'rgb(37 99 235 / 0.55)'
const PIN: Partial<Record<MarkKind, { glyph: LucideIcon; fill: string; word: string }>> = {
  note: { glyph: StickyNote, fill: '#475569', word: 'Note' },
  question: { glyph: MessageCircleQuestion, fill: '#7c3aed', word: 'Question' },
  photo: { glyph: Camera, fill: '#0f766e', word: 'Photo' },
}
export const KIND_WORD: Record<MarkKind, string> = {
  device: 'Device', note: 'Note', question: 'Question', photo: 'Photo', cable: 'Cable run', pen: 'Pen', arrow: 'Arrow', cloud: 'Cloud', text: 'Text',
}

type Aim = { id: string; fov_dir: number; fov_range: number }
export type Draft = { kind: 'cable' | 'pen' | 'arrow' | 'cloud'; points: Pt[]; color: string }

export function WalkPrintsLayer({ marks, codes, turn, ftPerPt, pageBox, showCones, hfov, selectedId, placing, onSelect, onCone, draft, photoCount }: {
  marks: WalkMark[]; codes: Map<string, string>; turn: number; ftPerPt: number | null; pageBox: number[]
  showCones: boolean; hfov: (itemId: string | null) => number | null   // a catalogue camera's field of view
  selectedId: string | null
  placing: boolean   // a tool is out: taps go through to the sheet
  onSelect?: (m: WalkMark) => void
  onCone?: (m: WalkMark, cone: { fov_dir: number; fov_range: number }) => void   // the selected camera's handle was dragged
  draft?: Draft | null
  photoCount?: (markId: string) => number
}) {
  const root = useRef<SVGGElement>(null)
  const [aim, setAim] = useState<Aim | null>(null)
  const pickable = !!onSelect && !placing
  const hit = (m: WalkMark) => pickable ? {
    role: 'button', tabIndex: 0, 'aria-pressed': m.id === selectedId, className: 'pointer-events-auto cursor-pointer outline-none',
    onPointerDown: (e: PointerEvent) => e.stopPropagation(),   // not a pan of the sheet
    onClick: (e: { stopPropagation: () => void }) => { e.stopPropagation(); onSelect!(m) },
    onKeyDown: (e: { key: string; preventDefault: () => void }) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect!(m) } },
  } : { role: 'img' }
  const label = (m: WalkMark) => {
    const feet = m.kind === 'cable' ? cableFeet(m.points, ftPerPt) : null
    return [codes.get(m.id) ?? KIND_WORD[m.kind], m.label, m.kind === 'cable' ? (feet === null ? 'no scale' : `${feet} ft`) : m.note].filter(Boolean).join(', ')
  }
  const cone = (m: WalkMark) => {
    const a = aim?.id === m.id ? aim : null
    return {
      dir: a?.fov_dir ?? m.fov_dir ?? 90,
      range: a?.fov_range ?? m.fov_range ?? defaultRange(ftPerPt, pageBox),
      angle: coneAngle(m, hfov(m.item_id), m.device_style as DeviceStyle | null),
    }
  }
  const cameras = marks.filter((m) => m.kind === 'device' && m.device_type === 'camera')
  const lines = marks.filter((m) => m.kind === 'cable' || m.kind === 'pen' || m.kind === 'arrow' || m.kind === 'cloud')
  const pins = marks.filter((m) => m.kind === 'device' || m.kind === 'note' || m.kind === 'question' || m.kind === 'photo' || m.kind === 'text')
  const selected = marks.find((m) => m.id === selectedId)
  const stroke = { fill: 'none', vectorEffect: 'non-scaling-stroke' as const, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const }
  const d = (m: { kind: string; points: Pt[] }) =>
    m.kind === 'arrow' ? arrowPath(m.points[0], m.points[1]) : m.kind === 'cloud' ? cloudPath(m.points[0], m.points[1])
      : `M${m.points.map((p) => `${p[0]} ${p[1]}`).join(' L')}`

  return (
    <g ref={root}>
      {showCones && cameras.map((m) => {
        const c = cone(m)
        return <path key={`cone-${m.id}`} data-cone={m.id} d={wedgePath(m.points[0], c.dir, c.angle, c.range)} fill={CONE_FILL}
          stroke={CONE_EDGE} strokeWidth={1} vectorEffect="non-scaling-stroke" />
      })}
      {lines.map((m) => {
        const colour = m.kind === 'cable' ? CABLE_COLOUR : m.color, on = m.id === selectedId
        return (
          <g key={m.id} data-mark-id={m.id} data-kind={m.kind} aria-label={label(m)} {...hit(m)}>
            {/* a 22 px wide invisible stroke: what a finger hits */}
            <path d={d(m)} {...stroke} stroke="transparent" strokeWidth={22} pointerEvents={pickable ? 'stroke' : 'none'} />
            {on && <path d={d(m)} {...stroke} stroke="var(--navy)" strokeWidth={7} opacity={0.35} />}
            <path d={d(m)} {...stroke} stroke={colour} strokeWidth={m.kind === 'cable' ? 3.5 : 2.5} strokeDasharray={m.kind === 'cable' ? '10 5' : undefined} />
          </g>
        )
      })}
      {lines.filter((m) => m.kind === 'cable').map((m) => {
        const feet = cableFeet(m.points, ftPerPt), end = m.points.at(-1)!
        return (
          <text key={`ft-${m.id}`} style={{ transform: pinTransform(end[0], end[1], turn) }} x={10} y={-8} fontSize={13} fontWeight={600}
            fill={CABLE_COLOUR} stroke="white" strokeWidth={3} paintOrder="stroke" pointerEvents="none">{feet === null ? 'set scale' : `${feet} ft`}</text>
        )
      })}
      {draft && draft.points.length > 0 && (
        <path data-draft="" d={d(draft)} {...stroke} stroke={draft.kind === 'cable' ? CABLE_COLOUR : draft.color} strokeWidth={2.5}
          strokeDasharray={draft.kind === 'cable' ? '10 5' : undefined} />
      )}
      {pins.map((m) => {
        const [x, y] = m.points[0], on = m.id === selectedId, p = PIN[m.kind], n = photoCount?.(m.id) ?? 0
        return (
          <g key={m.id} data-mark-id={m.id} data-kind={m.kind} aria-label={label(m)} {...hit(m)} style={{ transform: pinTransform(x, y, turn) }}>
            <circle r={22} fill="transparent" />
            {on && <circle r={22} fill="none" stroke="var(--navy)" strokeWidth={3} />}
            {m.kind === 'device' ? (
              <DeviceMarker type={m.device_type as DeviceType} style={m.device_style as DeviceStyle | null} fill="var(--navy)" label={codes.get(m.id)} />
            ) : m.kind === 'text' ? (
              <text y={6} fontSize={16} fontWeight={700} fill={m.color} stroke="white" strokeWidth={4} paintOrder="stroke">{m.note}</text>
            ) : p ? (
              <>
                <circle r={16} fill={p.fill} stroke="white" strokeWidth={2.5} style={{ filter: 'drop-shadow(0 1px 2px rgb(13 17 23 / 0.35))' }} />
                <p.glyph x={-9} y={-9} width={18} height={18} color="white" strokeWidth={2.5} aria-hidden />
              </>
            ) : null}
            {n > 0 && m.kind !== 'text' && (
              <g transform="translate(13,-15)" aria-hidden>
                <circle r={8} fill="#0f766e" stroke="white" strokeWidth={1.5} />
                <text y={3.5} textAnchor="middle" fontSize={10} fontWeight={700} fill="white">{n}</text>
              </g>
            )}
          </g>
        )
      })}
      {/* the selected camera's handle: drag to aim the cone and set how far it reaches */}
      {showCones && onCone && selected?.kind === 'device' && selected.device_type === 'camera' && (
        <ConeHandle mark={selected} {...cone(selected)} turn={turn} root={root} onAim={setAim} onDone={(c) => onCone(selected, c)} />
      )}
    </g>
  )
}

function ConeHandle({ mark, dir, range, turn, root, onAim, onDone }: {
  mark: WalkMark; dir: number; range: number; turn: number; root: RefObject<SVGGElement | null>
  onAim: (a: Aim | null) => void; onDone: (c: { fov_dir: number; fov_range: number }) => void
}) {
  const last = useRef<Aim | null>(null)
  const tip = coneTip(mark.points[0], dir, range)
  const toPage = (e: PointerEvent): Pt | null => {
    const m = root.current?.getScreenCTM()
    if (!m) return null
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse())
    return [p.x, p.y]
  }
  const set = (a: Aim | null) => { last.current = a; onAim(a) }
  return (
    <g data-cone-handle="" role="slider" aria-label="Aim camera: drag to turn and reach" aria-valuenow={Math.round(dir)}
      className="pointer-events-auto cursor-grab touch-none" style={{ transform: pinTransform(tip[0], tip[1], turn) }}
      onPointerDown={(e) => { e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId); set({ id: mark.id, fov_dir: dir, fov_range: range }) }}
      onPointerMove={(e) => {
        if (!last.current) return
        const p = toPage(e)
        if (p) set({ id: mark.id, ...coneFromHandle(mark.points[0], p) })
      }}
      onPointerUp={() => { const v = last.current; set(null); if (v) onDone({ fov_dir: v.fov_dir, fov_range: v.fov_range }) }}
      onPointerCancel={() => set(null)}
      onClick={(e) => e.stopPropagation()}>
      <circle r={22} fill="transparent" />
      <circle r={10} fill="white" stroke="#2563eb" strokeWidth={3} />
    </g>
  )
}
