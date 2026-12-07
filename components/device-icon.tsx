import { iconFor } from '@/lib/device-icons'
import type { DeviceStyle, DeviceType } from '@/lib/device-types'

// svgInner is our own constant markup (lib/device-icons.ts), never user text.
const glyph = (type: DeviceType | null, style: DeviceStyle | null) => ({ __html: iconFor(type, style).svgInner })
const stroke = { fill: 'none', stroke: 'currentColor', strokeLinecap: 'round', strokeLinejoin: 'round' } as const

// The icon on its own (palette rows, lists, cards): 24 x 24 grid in the text colour.
export function DeviceIcon({ type, style, size = 16, className }: { type: DeviceType | null; style: DeviceStyle | null; size?: number; className?: string }) {
  return <svg viewBox="0 0 24 24" width={size} height={size} strokeWidth={1.9} {...stroke} className={className} aria-hidden="true"
    dangerouslySetInnerHTML={glyph(type, style)} />
}

// The on-drawing marker, inside an SVG overlay, centred on 0,0 at screen size (the caller cancels the zoom): a circle in
// `fill` with a white glyph, a 2 px white ring and a soft shadow, and an optional mono label chip to the right.
export function DeviceMarker({ type, style, fill, size = 32, label }: {
  type: DeviceType | null; style: DeviceStyle | null; fill: string; size?: number; label?: string
}) {
  const r = size / 2, g = size * 19 / 32
  // shortcut: the chip's width is estimated from the label's length (mono 10.5 px), not measured.
  const chip = label ? label.length * 6.4 + 8 : 0
  return (
    <g data-device-marker="" style={{ filter: 'drop-shadow(0 1px 2px rgba(13,17,23,.38))' }}>
      <circle r={r - 1} fill={fill} stroke="white" strokeWidth={2} />
      <svg x={-g / 2} y={-g / 2} width={g} height={g} viewBox="0 0 24 24" strokeWidth={2.1} {...stroke} color="white" aria-hidden="true"
        dangerouslySetInnerHTML={glyph(type, style)} />
      {label && (
        <g transform={`translate(${r + 3}, 0)`}>
          <rect y={-8} width={chip} height={16} rx={4} fill="white" stroke="#d5dae2" />
          <text x={chip / 2} y={0} dominantBaseline="central" textAnchor="middle" fontFamily="var(--font-mono, monospace)" fontSize={10.5}
            fontWeight={600} fill="#0d1117">{label}</text>
        </g>
      )}
    </g>
  )
}
