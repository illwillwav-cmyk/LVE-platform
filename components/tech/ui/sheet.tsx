'use client'

import * as React from 'react'
import { Dialog as DialogPrimitive } from '@base-ui/react/dialog'
import { cn } from 'cn'
import { X } from 'lucide-react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { Button } from '@/components/ui/button'

// Full-screen sheet below 768 px; centred 560 px panel at 768 px and above.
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
  title: string
  subtitle?: string
  footer?: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Backdrop className="fixed inset-0 z-50 bg-black/40 duration-150 data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0" />
        <DialogPrimitive.Popup
          className={cn(
            'fixed inset-0 z-50 flex h-[100dvh] w-full flex-col overflow-hidden bg-background text-base text-foreground outline-none',
            'md:inset-auto md:top-1/2 md:left-1/2 md:h-auto md:max-h-[88dvh] md:w-full md:max-w-[560px] md:-translate-x-1/2 md:-translate-y-1/2 md:rounded-xl md:border md:shadow-xl',
            'duration-150 data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0',
          )}
        >
          <header className="flex shrink-0 items-center justify-between gap-2 border-b bg-background px-4 py-2.5">
            <div className="min-w-0">
              <DialogPrimitive.Title className="truncate text-lg font-semibold leading-tight">
                {title}
              </DialogPrimitive.Title>
              {subtitle ? <p className="truncate text-sm text-muted-foreground">{subtitle}</p> : null}
            </div>
            <DialogPrimitive.Close
              render={<Button variant="ghost" className="h-11 min-w-11 shrink-0 px-2.5 text-base" aria-label="Close" />}
            >
              <X className="size-5" aria-hidden />
              <span className="sr-only">Close</span>
            </DialogPrimitive.Close>
          </header>

          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4">{children}</div>

          {footer ? (
            <footer className="shrink-0 border-t bg-background px-4 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
              {footer}
            </footer>
          ) : null}
        </DialogPrimitive.Popup>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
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
