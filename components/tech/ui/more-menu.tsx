'use client'

import { Dialog as DialogPrimitive } from '@base-ui/react/dialog'
import { AlertTriangle, BookOpen, Boxes, CalendarDays, Camera, CheckCircle2, CheckSquare, ClipboardList, Settings, X } from 'lucide-react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import type { MoreLink } from '@/lib/phone-nav'

// Crew-safe: no money import. The phone's More drawer for the field and tech apps (opened from the top header).
const ICONS: Record<string, typeof CalendarDays> = {
  '/field/tasks': CheckSquare,
  '/field/roadblocks': AlertTriangle,
  '/field#review': CheckCircle2,
  '/field/schedule': CalendarDays,
  '/my/schedule': CalendarDays,
  '/field/walks': Camera,
  '/field/meetings': ClipboardList,
  '/field/inventory': Boxes,
  '/my/inventory': Boxes,
  '/guides': BookOpen,
  '/field/settings': Settings,
}

function isActive(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`)
}

export function MoreMenu({
  open,
  onOpenChange,
  label,
  title,
  links,
  badges,
  footer,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  label: string
  title: string
  links: MoreLink[]
  badges?: { problems: number; review: number }
  footer?: React.ReactNode
}) {
  const pathname = usePathname()

  // base-ui Dialog: Escape, outside tap, focus moved in and trapped, and focus back on the More button when it closes.
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
      <DialogPrimitive.Backdrop className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[1px]" />
      <DialogPrimitive.Popup aria-label={label} className="fixed inset-y-0 right-0 z-50 flex w-72 max-w-[85vw] flex-col bg-surface pt-[env(safe-area-inset-top)] shadow-[var(--shadow-pop)] outline-none">
        <div className="flex h-14 items-center justify-between border-b border-line px-4">
          <span className="text-sm font-semibold text-navy">{title}</span>
          <Button variant="ghost" size="icon" className="size-11" aria-label="Close menu" onClick={() => onOpenChange(false)}>
            <X className="size-5" aria-hidden />
          </Button>
        </div>
        <div className="flex-1 overflow-y-auto overscroll-contain px-3 py-3">
          <div className="flex flex-col gap-0.5">
            {links.map(({ href, label: text, badge }) => {
              const Icon = ICONS[href] ?? CalendarDays
              const active = isActive(pathname, href)
              const count = badge ? (badges?.[badge] ?? 0) : 0
              return (
                <Link
                  key={href}
                  href={href}
                  onClick={() => onOpenChange(false)}
                  aria-current={active ? 'page' : undefined}
                  className={`flex min-h-11 items-center gap-3 rounded-lg px-2.5 py-2 text-base transition-colors ${
                    active ? 'bg-navy-50 font-semibold text-navy' : 'text-ink hover:bg-sunken'
                  }`}
                >
                  <Icon className="size-5 shrink-0" aria-hidden />
                  <span className="flex-1">{text}</span>
                  {count > 0 && (
                    <Badge aria-label={badge === 'problems' ? `${count} open` : `${count} to review`}>{count}</Badge>
                  )}
                </Link>
              )
            })}
          </div>
        </div>
        {footer ? <div className="border-t border-line p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">{footer}</div> : null}
      </DialogPrimitive.Popup>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}
