'use client'

import * as React from 'react'
import { BookOpen, Boxes, CalendarDays, ClipboardCheck, LogOut } from 'lucide-react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { NotificationBell } from '@/components/notification-bell'
import { SaveStatus } from '@/components/save-status'
import { Button } from '@/components/ui/button'
import { clearOfflineCache } from '@/lib/offline-cache'
import { createClient } from '@/lib/supabase/client'
import { lockVault } from '@/lib/vault'

export const TECH_TABS = [
  { href: '/my', label: 'Today', icon: ClipboardCheck, exact: true },
  { href: '/my/schedule', label: 'Schedule', icon: CalendarDays, exact: false },
  { href: '/my/inventory', label: 'Stock', icon: Boxes, exact: false },
  { href: '/guides', label: 'Guide', icon: BookOpen, exact: false },
] as const

function isTabActive(pathname: string, href: string, exact: boolean) {
  if (exact) return pathname === href || pathname.startsWith('/my/jobs')
  return pathname === href || pathname.startsWith(`${href}/`)
}

// Top navigation + mobile 56 px bottom tab bar (replaces TechHeader).
// Keeps aria-label="Tech navigation" and aria-label="Tech quick navigation" for accessibility & tests.
export function TechChrome({ todayBadge }: { todayBadge?: number | null }) {
  const pathname = usePathname()
  const router = useRouter()

  async function signOut() {
    clearOfflineCache()
    await lockVault()
    await createClient().auth.signOut()
    router.replace('/login')
    router.refresh()
  }

  return (
    <>
      <header className="sticky top-0 z-30 border-b-2 border-b-primary bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/85">
        <nav aria-label="Tech navigation" className="mx-auto flex h-14 max-w-[1440px] items-center gap-1 px-3">
          <Link href="/my" aria-label="Home" className="mr-1 flex h-11 shrink-0 items-center rounded-md">
            {/* eslint-disable-next-line @next/next/no-img-element -- plain img avoids extra loaders */}
            <img src="/logo.png" alt="LVE" className="h-auto max-h-7 w-auto max-w-[40vw]" />
          </Link>

          <div className="hidden items-center gap-1 md:flex">
            {TECH_TABS.map(({ href, label, exact }) => {
              const active = isTabActive(pathname, href, exact)
              return (
                <Link
                  key={href}
                  href={href}
                  aria-current={active ? 'page' : undefined}
                  className="relative flex h-11 shrink-0 items-center gap-1.5 rounded-md px-3 text-sm font-medium hover:bg-muted aria-[current=page]:bg-muted aria-[current=page]:text-primary aria-[current=page]:shadow-[inset_0_-2px_0_var(--brand-red)]"
                >
                  <span>{label}</span>
                  {href === '/my' && todayBadge ? (
                    <span className="rounded-full bg-primary px-1.5 py-0.5 text-xs font-semibold text-primary-foreground">
                      {todayBadge}
                    </span>
                  ) : null}
                </Link>
              )
            })}
          </div>

          <div className="ml-auto flex shrink-0 items-center gap-1">
            <SaveStatus />
            <NotificationBell area="tech" />
            <Button variant="ghost" className="h-11 min-w-11 text-sm" aria-label="Sign out" onClick={signOut}>
              <LogOut className="size-5 sm:hidden" aria-hidden />
              <span className="hidden sm:inline">Sign out</span>
            </Button>
          </div>
        </nav>
      </header>

      <nav
        aria-label="Tech quick navigation"
        className="fixed inset-x-0 bottom-0 z-30 border-t bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur supports-[backdrop-filter]:bg-background/85 md:hidden"
      >
        <div className="grid h-14 grid-cols-4 items-center">
          {TECH_TABS.map(({ href, label, icon: Icon, exact }) => {
            const active = isTabActive(pathname, href, exact)
            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? 'page' : undefined}
                className={`relative flex h-11 flex-col items-center justify-center gap-0.5 px-1 text-xs font-medium transition-colors ${
                  active ? 'text-primary' : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {active ? (
                  <span
                    aria-hidden
                    className="absolute inset-x-3 -top-1.5 h-0.5 rounded-full bg-[var(--brand-red)]"
                  />
                ) : null}
                <span className="relative">
                  <Icon className={`size-5 ${active ? 'stroke-[2.25]' : ''}`} aria-hidden />
                  {href === '/my' && todayBadge ? (
                    <span className="absolute -top-1 -right-2.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-semibold text-primary-foreground">
                      {todayBadge}
                    </span>
                  ) : null}
                </span>
                <span>{label}</span>
              </Link>
            )
          })}
        </div>
      </nav>
    </>
  )
}

// Responsive tech page shell: single column on phones/tablets, three-column workspace from 1024 px.
export function AppShell({
  header,
  left,
  right,
  children,
}: {
  header?: React.ReactNode
  left?: React.ReactNode
  right?: React.ReactNode
  children: React.ReactNode
}) {
  const hasLeft = Boolean(left)
  const hasRight = Boolean(right)
  const gridClass =
    hasLeft && hasRight
      ? 'lg:grid lg:grid-cols-[300px_minmax(0,1fr)_300px] lg:items-start lg:gap-5'
      : hasLeft
        ? 'lg:grid lg:grid-cols-[340px_minmax(0,1fr)] lg:items-start lg:gap-5'
        : hasRight
          ? 'lg:grid lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start lg:gap-5'
          : 'mx-auto max-w-2xl'

  return (
    <div className="space-y-4">
      {header ? <div>{header}</div> : null}
      <div className={gridClass}>
        {hasLeft ? <aside className="hidden lg:block">{left}</aside> : null}
        <div className="min-w-0">{children}</div>
        {hasRight ? <aside className="hidden lg:block">{right}</aside> : null}
      </div>
    </div>
  )
}
