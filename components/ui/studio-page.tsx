import { cn } from 'cn'
import { useId, type ReactNode } from 'react'

// A Studio card: 12 px radius, 16 px padding, the card shadow.
export const CARD = 'rounded-[12px] border border-line bg-surface p-4 shadow-card'
// A card's heading (.ch h3) and its count (.ct).
export const CARD_HEAD = 'text-[13px] font-semibold text-ink max-md:text-base'
export const CARD_COUNT = 'text-xs text-ink-muted tabular-nums'

// The mockup's .card / .ch / .cb / .rows / .row, for a card with a title bar: the frame has no padding, the bar is
// 48 px with a hairline under it, and rows are split by hairlines (never boxes inside the card).
export const CARD_FRAME = 'flex min-w-0 flex-col rounded-[12px] border border-line bg-surface shadow-card'
export const CARD_BAR = 'flex min-h-12 items-center gap-2 border-b border-line2 px-4 py-3'
export const CARD_PILL = 'rounded-[5px] bg-sunken px-1.5 py-0.5 font-mono text-[11px] font-semibold text-ink-muted tabular-nums max-md:text-base'
export const CARD_BODY = 'px-4 py-3.5'
export const CARD_ROWS = 'flex flex-col divide-y divide-line2'
export const CARD_ROW = 'flex min-w-0 items-center gap-3 py-[11px] pr-4 pl-[18px]'
// 44 px below 1024 px and on any coarse pointer (a Surface's touch screen): every control and every link in a card.
export const TOUCH = 'max-lg:min-h-11 pointer-coarse:min-h-11'

// The mockup's .toolbar of .chipf filter chips: a row that wraps, and on a phone scrolls sideways inside itself.
export const CHIP_BAR = 'flex flex-wrap items-center gap-2 max-sm:flex-nowrap max-sm:overflow-x-auto'
// A filter chip (.chipf): put it on a <button aria-pressed>. The count inside is a CHIP_COUNT span.
export const CHIP_FILTER = 'inline-flex min-h-[30px] shrink-0 items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 text-[12.5px] font-medium whitespace-nowrap text-ink2 hover:bg-sunken aria-pressed:border-[#b9c7e8] aria-pressed:bg-navy-50 aria-pressed:text-navy max-sm:text-base pointer-coarse:min-h-11'
export const CHIP_COUNT = 'font-mono text-[11px] font-semibold text-ink-muted max-sm:text-sm'
// The mockup's .seg tray for a role=tab switch (Segmented is the aria-pressed one): put SEG on the list, SEG_TAB on each tab.
export const SEG = 'inline-flex gap-0.5 rounded-[9px] border border-line bg-sunken p-0.5'
export const SEG_TAB = 'inline-flex min-h-7 items-center gap-1.5 rounded-[7px] px-2.5 text-[13px] font-medium whitespace-nowrap text-ink-muted aria-selected:bg-surface aria-selected:text-ink aria-selected:shadow-card max-sm:text-base pointer-coarse:min-h-11'

// The mockup's .tbl: put TBL on the table, TBL_HEAD on each th and TBL_CELL on each td. CELL_SUB is a 2-line cell's
// second line (16 px on a phone). Wrap the table in an overflow-x-auto div so it scrolls inside its card.
export const TBL = 'w-full border-collapse text-[13px] max-sm:text-base'
export const TBL_HEAD = 'sticky top-0 border-b border-line bg-surface px-2.5 py-[9px] text-left text-[11.5px] font-medium whitespace-nowrap text-ink-muted max-sm:text-sm'
export const TBL_CELL = 'border-b border-line2 p-2.5 align-middle [tr:last-child>&]:border-b-0'
export const CELL_SUB = 'block text-xs text-ink-muted max-sm:text-base'

// A card's "No X yet." line: it sits inside the card under its bar, with a small sunken icon and an optional action.
export function EmptyState({ icon, children, action }: { icon?: ReactNode; children: ReactNode; action?: ReactNode }) {
  return (
    <div className={cn(CARD_BODY, 'flex flex-wrap items-center gap-3')}>
      {icon && <span aria-hidden className="grid size-[30px] shrink-0 place-items-center rounded-lg bg-sunken text-ink2 [&>svg]:size-4">{icon}</span>}
      <p className="min-w-0 flex-1 text-sm text-ink2 max-sm:text-base">{children}</p>
      {action}
    </div>
  )
}

// A card with a title bar: the title (an h2, so a section is named by it), an optional count pill and actions on
// the right. Children go straight under the bar: wrap them in CARD_BODY, or a CARD_ROWS list of CARD_ROW rows.
export function StudioCard({ title, count, actions, children, className, as: Tag = 'section' }: {
  title: ReactNode; count?: ReactNode; actions?: ReactNode; children?: ReactNode; className?: string; as?: 'section' | 'aside' | 'div'
}) {
  const id = useId()
  return (
    <Tag aria-labelledby={id} className={cn(CARD_FRAME, className)}>
      {/* wraps, so actions drop under the title on a phone instead of squeezing it */}
      <div className={cn(CARD_BAR, 'flex-wrap')}>
        <h2 id={id} className={cn(CARD_HEAD, 'min-w-0 break-words')}>{title}</h2>
        {count != null && <span className={CARD_PILL}>{count}</span>}
        {actions && <div className="ml-auto flex flex-wrap items-center justify-end gap-1.5 text-xs">{actions}</div>}
      </div>
      {children}
    </Tag>
  )
}

// The grey Studio canvas for an office page. The negative margins cancel <main>'s padding (p-3 pb-6 sm:p-4 lg:p-6, plus
// --office-bar at the bottom under 1024 px, so the grey runs under the phone bottom bar)
// and the padding puts it back, so the grey reaches the shell's edges; the min height fills the view under the
// header (56 px on a phone, 48 px on a desktop). Never used on the estimate pages.
export function StudioPage({ children, className }: { children: ReactNode; className?: string }) {
  return (
    // data-studio scopes the mockup's button and tab sizes (globals.css) to Studio pages, so Estimating is untouched.
    <div data-studio="" className={cn('-m-3 -mb-[calc(var(--office-bar,0px)+1.5rem)] flex min-h-[calc(100dvh-3.5rem)] flex-col gap-4 bg-page p-3 pb-[calc(var(--office-bar,0px)+1.5rem)] sm:-m-4 sm:-mb-[calc(var(--office-bar,0px)+1rem)] sm:p-4 sm:pb-[calc(var(--office-bar,0px)+1rem)] lg:-m-6 lg:min-h-[calc(100dvh-3rem)] lg:p-6', className)}>
      {children}
    </div>
  )
}

// The page's one h1, with a small eyebrow over it and the page's actions beside it (under it on a phone). `compact`: an
// 18 px title, for a page whose workspace needs the height (the job's Plans).
export function PageHead({ eyebrow, title, actions, meta, compact = false }: { eyebrow?: ReactNode; title: ReactNode; actions?: ReactNode; meta?: ReactNode; compact?: boolean }) {
  return (
    <div data-page-head className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {eyebrow && <div className="mb-0.5 flex flex-wrap items-center gap-1.5 text-xs font-semibold tracking-[.06em] text-ink-muted uppercase">{eyebrow}</div>}
        <h1 className={cn('leading-[1.2] font-bold tracking-[-.02em] break-words text-ink', compact ? 'text-lg' : 'text-[21px] sm:text-2xl')}>{title}</h1>
        {meta && <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-muted">{meta}</div>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}
