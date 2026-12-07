import { cn } from 'cn'
import type { ReactNode } from 'react'
import type { PinTone } from '@/lib/plans'

// Studio building blocks. Literal class names, so Tailwind sees every one.
const CHIP: Record<PinTone, string> = {
  todo: 'bg-status-todo-50 text-status-todo-ink',
  scheduled: 'bg-status-scheduled-50 text-status-scheduled-ink',
  prog: 'bg-status-prog-50 text-status-prog-ink',
  block: 'bg-status-block-50 text-status-block-ink',
  review: 'bg-status-review-50 text-status-review-ink',
  done: 'bg-status-done-50 text-status-done-ink',
  photo: 'bg-status-photo-50 text-status-photo-ink',
  navy: 'bg-navy-50 text-navy',
}
// The 3 px status edge on a task, problem or pin card.
export const STATUS_EDGE: Record<PinTone, string> = {
  todo: 'border-l-status-todo', scheduled: 'border-l-status-scheduled', prog: 'border-l-status-prog', block: 'border-l-status-block',
  review: 'border-l-status-review', done: 'border-l-status-done', photo: 'border-l-status-photo', navy: 'border-l-navy',
}
// The mockup's .edge::before: a 3 px bar inset 10 px top and bottom, rounded on the right, for a CARD_ROW inside a card.
const EDGE_BASE = 'relative before:absolute before:top-2.5 before:bottom-2.5 before:left-0 before:w-[3px] before:rounded-r-[3px]'
export const ROW_EDGE: Record<PinTone, string> = {
  todo: `${EDGE_BASE} before:bg-status-todo`, scheduled: `${EDGE_BASE} before:bg-status-scheduled`, prog: `${EDGE_BASE} before:bg-status-prog`,
  block: `${EDGE_BASE} before:bg-status-block`, review: `${EDGE_BASE} before:bg-status-review`, done: `${EDGE_BASE} before:bg-status-done`,
  photo: `${EDGE_BASE} before:bg-status-photo`, navy: `${EDGE_BASE} before:bg-navy`,
}

// A status: -50 fill, -ink text, an icon and a word (colour is never the only signal).
export function StatusChip({ tone, icon, children, className }: { tone: PinTone; icon?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <span className={cn('inline-flex h-6 shrink-0 items-center gap-1 rounded-full px-2 text-xs font-semibold whitespace-nowrap [&>svg]:size-3.5', CHIP[tone], className)}>
      {icon}{children}
    </span>
  )
}

// A short ID such as T-14 or J-1007: a small sunken mono pill.
export function MonoId({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cn('inline-flex h-5 shrink-0 items-center rounded-md bg-sunken px-1.5 font-mono text-[11px] font-semibold text-ink2', className)}>{children}</span>
}
