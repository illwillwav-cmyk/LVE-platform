import type { CSSProperties } from 'react'

// The mockup's .bar: a 6 px track with a fill in `colour` (navy by default). `label` says it in words ("52 of 96 tested").
export function Bar({ value, max, label, colour = 'var(--navy)', className }: { value: number; max: number; label: string; colour?: string; className?: string }) {
  const pct = max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : 0
  return (
    <div role="img" aria-label={label} className={`flex h-1.5 overflow-hidden rounded-[3px] bg-line2 ${className ?? ''}`}>
      <i className="block h-full" style={{ width: `${pct}%`, background: colour } as CSSProperties} />
    </div>
  )
}
