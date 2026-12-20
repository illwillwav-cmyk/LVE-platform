'use client'

import * as React from 'react'
import { useQuery } from '@tanstack/react-query'
import { BookOpen, Boxes, CalendarDays, ClipboardCheck, LogOut } from 'lucide-react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { NotificationBell } from '@/components/notification-bell'
import { useViewAs } from '@/components/view-as/context'
import { SaveStatus } from '@/components/save-status'
import { Button } from '@/components/ui/button'
import { meQuery } from '@/components/tech/check-in-card'
import { MoreMenu } from '@/components/tech/ui/more-menu'
import { PhoneTabBar } from '@/components/tech/ui/phone-tab-bar'
import { clearOfflineCache } from '@/lib/offline-cache'
import { createClient } from '@/lib/supabase/client'
import { dropPushSubscription } from '@/lib/push-client'
import { moreLinks } from '@/lib/phone-nav'
import { fetchMyName, initialsOf, myNameKey } from '@/lib/tech'
import { lockVault } from '@/lib/vault'

export const TECH_TABS = [
  { href: '/my', label: 'Today', icon: ClipboardCheck, exact: true },
  { href: '/my/schedule', label: 'Schedule', icon: CalendarDays, exact: false },
  { href: '/my/inventory', label: 'Stock', icon: Boxes, exact: false },
  { href: '/guides', label: 'Guide', icon: BookOpen, exact: false },
] as const

// Whose screens these are: the signed-in tech's own name (persisted under `my`), or, viewing as, the tech viewed.
export function useMyName(): string {
  const viewAs = useViewAs()
  const { data: me } = useQuery(meQuery)
  const name = useQuery({ queryKey: myNameKey, queryFn: () => fetchMyName(createClient(), me!), enabled: !viewAs && !!me, staleTime: 60 * 60_000 })
  return viewAs?.name ?? name.data ?? ''
}

function isTabActive(pathname: string, href: string, exact: boolean) {
  if (exact) return pathname === href || pathname.startsWith('/my/jobs')
  return pathname === href || pathname.startsWith(`${href}/`)
}

// Top navigation + the Studio phone tab bar below 768 px (Schedule, Stock and Guide move to the header's More there).
// Keeps aria-label="Tech navigation" and aria-label="Tech quick navigation" for accessibility & tests.
export function TechChrome({ todayBadge }: { todayBadge?: number | null }) {
  const pathname = usePathname()
  const router = useRouter()
  // Viewing as a tech (office, read only): no bell (the office user's own notices).
  const viewing = !!useViewAs()
  const [moreOpen, setMoreOpen] = React.useState(false)
  const initials = initialsOf(useMyName())

  async function signOut() {
    clearOfflineCache()
    await lockVault()
    await dropPushSubscription()
    await createClient().auth.signOut({ scope: 'local' })
    router.replace('/login')
    router.refresh()
  }

  return (
    <>
      {/* Below 768 px a slim see-through row on the grey page (logo, save status, avatar More); from 768 px the white bar. */}
      <header className="sticky top-0 z-30 bg-page/90 backdrop-blur md:border-b-2 md:border-b-primary md:bg-background/95 md:supports-[backdrop-filter]:bg-background/85">
        <nav aria-label="Tech navigation" className="mx-auto flex h-14 max-w-[1440px] items-center gap-1 px-3">
          <Link href="/my" aria-label="Home" className="mr-1 flex h-11 shrink-0 items-center rounded-md">
            {/* eslint-disable-next-line @next/next/no-img-element -- plain img avoids extra loaders */}
            <img src="/logo.png" alt="LVE" className="h-auto max-h-6 w-auto max-w-[40vw] md:max-h-7" />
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
            {!viewing && (
              <span className="hidden md:contents">
                <NotificationBell area="tech" />
              </span>
            )}
            <button type="button" className="grid size-11 place-items-center rounded-full md:hidden" aria-label="More" aria-expanded={moreOpen} onClick={() => setMoreOpen(true)}>
              <span aria-hidden className="grid size-[34px] place-items-center rounded-full bg-navy-50 text-sm font-bold text-navy">{initials || '•••'}</span>
            </button>
            <Button variant="ghost" className="hidden h-11 min-w-11 text-sm md:inline-flex" aria-label="Sign out" onClick={signOut}>
              Sign out
            </Button>
          </div>
        </nav>
      </header>

      <MoreMenu open={moreOpen} onOpenChange={setMoreOpen} label="Tech menu" title="Menu" links={moreLinks('tech')}
        footer={
          <Button variant="ghost" className="h-[52px] w-full justify-start gap-3 px-2.5 text-base" onClick={signOut}>
            <LogOut className="size-5" aria-hidden />
            Sign out
          </Button>
        } />
      <PhoneTabBar app="tech" label="Tech quick navigation" readOnly={viewing} todayBadge={todayBadge ?? undefined} className="md:hidden" />
    </>
  )
}

// Responsive tech page shell: single column on phones/tablets, three-column workspace from 1024 px.
export function AppShell({
  header,
  left,
  right,
  wide,
  children,
}: {
  header?: React.ReactNode
  left?: React.ReactNode
  right?: React.ReactNode
  wide?: boolean   // no side columns and the full width (a job's Plans), not the narrow reading column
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
          : wide ? '' : 'mx-auto max-w-2xl'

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
