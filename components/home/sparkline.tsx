'use client'
// A tiny trend line (the mockup's svg.spark, 96 × 32), scaled min to max so a high baseline still shows its trend.
// Hover or tap reads the nearest point; it is a slider to screen readers, so the arrow keys step through the points.
import { useState } from 'react'

export interface SparkPoint { label: string; value: number }

const W = 96, H = 32, P = 3

const TONE = { navy: { area: 'fill-navy-50', line: 'stroke-navy', dot: 'fill-navy' }, prog: { area: 'fill-status-prog-50', line: 'stroke-status-prog', dot: 'fill-status-prog' } }

export function Sparkline({ name, points, format, tone = 'navy' }: { name: string; points: SparkPoint[]; format: (v: number) => string; tone?: keyof typeof TONE }) {
  const [active, setActive] = useState<number | null>(null)
  if (points.length < 2) return null
  const last = points.length - 1
  const values = points.map((p) => p.value)
  const min = Math.min(...values), range = Math.max(...values) - min || 1
  const x = (i: number) => P + (i * (W - 2 * P)) / last
  const y = (v: number) => H - P - ((v - min) / range) * (H - 2 * P)
  const line = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join('')
  const at = (clientX: number, box: DOMRect) => setActive(Math.min(last, Math.max(0, Math.round(((clientX - box.left) / box.width) * last))))
  const read = (i: number) => `${points[i].label}: ${format(points[i].value)}`
  const shown = active ?? last
  return (
    <div
      tabIndex={0}
      role="slider"
      aria-label={`${name} by week`}
      aria-valuemin={0}
      aria-valuemax={last}
      aria-valuenow={shown}
      aria-valuetext={read(shown)}
      data-sparkline
      className="relative flex h-8 w-24 shrink-0 items-center rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:h-11"
      onPointerMove={(e) => at(e.clientX, e.currentTarget.getBoundingClientRect())}
      onPointerDown={(e) => at(e.clientX, e.currentTarget.getBoundingClientRect())}
      onPointerLeave={(e) => { if (e.pointerType === 'mouse') setActive(null) }}
      onBlur={() => setActive(null)}
      onKeyDown={(e) => {
        const step = e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -1 : e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 1 : 0
        if (!step) return
        e.preventDefault()
        setActive(Math.min(last, Math.max(0, (active ?? last) + step)))
      }}
    >
      <svg viewBox={`0 0 ${W} ${H}`} className="h-8 w-24 overflow-visible" aria-hidden>
        <path d={`${line}L${x(last)},${H}L${x(0)},${H}Z`} className={TONE[tone].area} />
        <path d={line} className={`fill-none ${TONE[tone].line}`} strokeWidth={1.75} strokeLinejoin="round" strokeLinecap="round" />
        <circle cx={x(shown)} cy={y(points[shown].value)} r={active === null ? 2.5 : 3.5} className={TONE[tone].dot} />
      </svg>
      {active !== null && (
        <span className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 -translate-x-1/2 rounded-md bg-ink px-1.5 py-0.5 text-xs font-semibold whitespace-nowrap text-surface tabular-nums shadow-card max-md:text-base">
          {read(active)}
        </span>
      )}
    </div>
  )
}
