import type { ReactNode } from 'react'

// The mockup's .ring: a 36 x 36 SVG circle (r 15.5, pathLength 100) filled to `pct`, the value and a caption in the middle.
export function Ring({ pct, label, value, caption, size = 112, colour = 'var(--status-done)' }: {
  pct: number; label: string; value: ReactNode; caption?: ReactNode; size?: number; colour?: string
}) {
  const p = Math.min(100, Math.max(0, pct))
  return (
    <div role="img" aria-label={label} className="relative shrink-0" style={{ width: size, height: size }}>
      <svg viewBox="0 0 36 36" className="size-full -rotate-90" aria-hidden>
        <circle cx="18" cy="18" r="15.5" fill="none" stroke="var(--line2)" strokeWidth="3" />
        <circle cx="18" cy="18" r="15.5" fill="none" stroke={colour} strokeWidth="3" strokeLinecap="round" pathLength={100} strokeDasharray={`${p} 100`} />
      </svg>
      <div aria-hidden className="absolute inset-0 grid place-content-center text-center">
        <b className="text-[26px] leading-none font-semibold tracking-[-.02em] text-ink">{value}</b>
        {caption && <small className="mt-1 text-[11px] text-ink-muted max-md:text-base">{caption}</small>}
      </div>
    </div>
  )
}
