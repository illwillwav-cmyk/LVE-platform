'use client'

import * as React from 'react'
import { Dialog as DialogPrimitive } from '@base-ui/react/dialog'
import { cn } from 'cn'
import { X } from 'lucide-react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { Button } from '@/components/ui/button'

// Bottom sheet below 768 px (up to 92 dvh, scrolls inside, grab bar); centred 560 px panel at 768 px and above.
export function TechSheet({
  open,
  onOpenChange,
  title,
  subtitle,
  footer,
  children,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: React.ReactNode
  subtitle?: string
  footer?: React.ReactNode
  children: React.ReactNode
}) {
  const kb = useKeyboardInset(open)
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Backdrop className="fixed inset-0 z-50 bg-black/40 duration-150 data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0" />
        <DialogPrimitive.Popup
          style={kb ? ({ '--kb': `${kb.inset}px`, '--vvh': `${kb.height}px` } as React.CSSProperties) : undefined}
          className={cn(
            'fixed inset-x-0 bottom-[var(--kb,0px)] z-50 flex max-h-[calc(var(--vvh,100dvh)*0.92)] w-full flex-col overflow-hidden rounded-t-[22px] bg-surface text-base text-ink shadow-[var(--shadow-pop)] outline-none',
            'md:inset-auto md:bottom-auto md:top-1/2 md:left-1/2 md:max-h-[88dvh] md:w-full md:max-w-[560px] md:-translate-x-1/2 md:-translate-y-1/2 md:rounded-xl md:border md:shadow-xl',
            'duration-150 data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0',
          )}
        >
          <div aria-hidden className="mx-auto mt-2 h-[5px] w-[38px] shrink-0 rounded-full bg-line2 md:hidden" />
          <header className="flex shrink-0 items-center justify-between gap-2 border-b border-line px-4 py-2.5">
            <div className="min-w-0">
              <DialogPrimitive.Title className="truncate text-lg font-semibold leading-tight">
                {title}
              </DialogPrimitive.Title>
              {subtitle ? <p className="truncate text-sm text-ink-muted">{subtitle}</p> : null}
            </div>
            <DialogPrimitive.Close
              render={<Button variant="ghost" className="h-11 min-w-11 shrink-0 px-2.5 text-base" aria-label="Close" />}
            >
              <X className="size-5" aria-hidden />
              <span className="sr-only">Close</span>
            </DialogPrimitive.Close>
          </header>

          <div className={cn('min-h-0 flex-1 overflow-y-auto overscroll-contain p-4', !footer && 'pb-[calc(1rem+env(safe-area-inset-bottom))]')}>
            {children}
          </div>

          {footer ? (
            <footer className="shrink-0 border-t border-line bg-surface px-4 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
              {footer}
            </footer>
          ) : null}
        </DialogPrimitive.Popup>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}

// iOS Safari (and Chrome on Android by default) leave the layout viewport alone when the keyboard opens, so a sheet at
// bottom-0 sits under it. Following the visual viewport lifts the sheet, its field and its footer above the keyboard.
function useKeyboardInset(open: boolean) {
  const [kb, setKb] = React.useState<{ inset: number; height: number } | null>(null)
  React.useEffect(() => {
    const vv = typeof window === 'undefined' ? undefined : window.visualViewport
    if (!open || !vv) return
    const sync = () => {
      // Pinch-zoomed (scale > 1) shrinks the visual viewport too; that is not a keyboard.
      const inset = vv.scale > 1.01 ? 0 : Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop))
      setKb(inset > 0 ? { inset, height: Math.round(vv.height) } : null)
    }
    sync()
    vv.addEventListener('resize', sync)
    vv.addEventListener('scroll', sync)
    return () => {
      vv.removeEventListener('resize', sync)
      vv.removeEventListener('scroll', sync)
      setKb(null)
    }
  }, [open])
  return kb
}

// URL-driven sheet state (?sheet=<name>) so the phone's Back button closes it naturally.
export function useSheetParam() {
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const current = searchParams.get('sheet')

  const openSheet = React.useCallback(
    (name: string) => {
      const next = new URLSearchParams(searchParams.toString())
      next.set('sheet', name)
      router.push(`${pathname}?${next.toString()}`, { scroll: false })
    },
    [pathname, router, searchParams],
  )

  const closeSheet = React.useCallback(() => {
    const next = new URLSearchParams(searchParams.toString())
    next.delete('sheet')
    const qs = next.toString()
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false })
  }, [pathname, router, searchParams])

  return { current, openSheet, closeSheet }
}
