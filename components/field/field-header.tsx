'use client'

import { useQuery } from '@tanstack/react-query'
import { LogOut, Menu } from 'lucide-react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { useState } from 'react'
import { ModeSwitch } from '@/components/mode-switch'
import { NotificationBell } from '@/components/notification-bell'
import { SaveStatus } from '@/components/save-status'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { MoreMenu } from '@/components/tech/ui/more-menu'
import { PhoneTabBar } from '@/components/tech/ui/phone-tab-bar'
import { ViewAsPicker } from '@/components/view-as/picker'
import { fetchSupervisorBadges, supervisorBadgesKey } from '@/lib/field'
import { clearOfflineCache } from '@/lib/offline-cache'
import { createClient } from '@/lib/supabase/client'
import { dropPushSubscription } from '@/lib/push-client'
import { moreLinks } from '@/lib/phone-nav'
import { lockVault } from '@/lib/vault'

// Crew-safe (the guide pages render it too): no money import.
const desktopPrimaryLinks = [
  { href: '/field', label: 'Home', exact: true },
  { href: '/field/schedule', label: 'Schedule', exact: false },
  { href: '/field/walks', label: 'Walks', exact: false },
  { href: '/field/inventory', label: 'Inventory', exact: false },
  { href: '/field/tasks', label: 'Tasks', exact: false },
] as const

const desktopSecondaryLinks = [
  { href: '/field/jobs', label: 'Jobs' },
  { href: '/field/roadblocks', label: 'Problems' },
  { href: '/field/meetings', label: 'Meetings' },
  { href: '/guides', label: 'Field Guide' },
  { href: '/field/settings', label: 'Settings' },
] as const

function isTabActive(pathname: string, href: string, exact = false) {
  return exact ? pathname === href : pathname === href || pathname.startsWith(`${href}/`)
}

// The field app's navigation (supervisors, and office in field mode). Its only way into the office app is the office-only mode switch.
// viewingAs: an office user viewing as a supervisor; the banner's Exit is then the only way out, and the bell (the office
// user's own notices) is hidden.
export function FieldHeader({ isOffice = false, viewingAs = false }: { isOffice?: boolean; viewingAs?: boolean }) {
  const officeTools = isOffice && !viewingAs
  const pathname = usePathname()
  const router = useRouter()
  const [drawerOpen, setDrawerOpen] = useState(false)
  const { data: badges } = useQuery({
    queryKey: supervisorBadgesKey,
    queryFn: () => fetchSupervisorBadges(createClient()),
    refetchInterval: 15_000,
  })
  const problems = badges?.problems ?? 0
  const review = badges?.review ?? 0

  async function signOut() {
    setDrawerOpen(false)
    clearOfflineCache()
    await lockVault()
    await dropPushSubscription()
    await createClient().auth.signOut({ scope: 'local' })
    router.replace('/login')
    router.refresh()
  }

  return (
    <>
      <header className="sticky top-0 z-30 border-b-2 border-b-primary bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/85">
        <nav aria-label="Supervisor navigation" className="flex h-14 items-center gap-1 px-3">
          <Link href="/field" aria-label="Home" className="mr-1 flex h-11 shrink-0 items-center rounded-md">
            {/* eslint-disable-next-line @next/next/no-img-element -- a plain image keeps the page free of loaders */}
            <img src="/logo.png" alt="LVE" className="h-auto max-h-7 w-auto max-w-[40vw]" />
          </Link>

          {/* Tablet/desktop inline links */}
          <div className="hidden items-center gap-0.5 lg:flex">
            {desktopPrimaryLinks.map(({ href, label, exact }) => (
              <Link
                key={href}
                href={href}
                aria-current={isTabActive(pathname, href, exact) ? 'page' : undefined}
                className="flex h-11 shrink-0 items-center rounded-md px-2.5 text-sm font-medium hover:bg-muted aria-[current=page]:bg-muted aria-[current=page]:text-primary aria-[current=page]:shadow-[inset_0_-2px_0_var(--brand-red)]"
              >
                {label}
              </Link>
            ))}
            {desktopSecondaryLinks.map(({ href, label }) => (
              <Link
                key={href}
                href={href}
                aria-current={isTabActive(pathname, href) ? 'page' : undefined}
                className="flex h-11 shrink-0 items-center rounded-md px-2.5 text-sm font-medium hover:bg-muted aria-[current=page]:bg-muted aria-[current=page]:text-primary aria-[current=page]:shadow-[inset_0_-2px_0_var(--brand-red)]"
              >
                {label}
                {href === '/field/roadblocks' && problems > 0 && (
                  <Badge className="ml-1" aria-label={`${problems} open`}>
                    {problems}
                  </Badge>
                )}
              </Link>
            ))}
          </div>

          <div className="ml-auto flex shrink-0 items-center gap-1">
            <SaveStatus />
            {!viewingAs && (
              <span className="hidden lg:contents">
                <NotificationBell area="field" />
              </span>
            )}
            {officeTools && <ViewAsPicker className="hidden lg:inline-flex" />}
            {officeTools && <ModeSwitch to="office" className="hidden lg:inline-flex" />}
            <Button variant="ghost" className="hidden h-11 text-sm lg:inline-flex" onClick={signOut}>
              Sign out
            </Button>
            <Button variant="ghost" className="size-11 lg:hidden" aria-label="More" aria-expanded={drawerOpen} onClick={() => setDrawerOpen(true)}>
              <Menu className="size-6" aria-hidden />
            </Button>
          </div>
        </nav>
      </header>

      {/* Phones and tablets: the More drawer (secondary tools, office tools and sign out) and the Studio tab bar */}
      <MoreMenu
        open={drawerOpen}
        onOpenChange={setDrawerOpen}
        label="Supervisor menu"
        title="Field Menu"
        links={moreLinks('field')}
        badges={{ problems, review }}
        footer={
          <>
            {officeTools && <ViewAsPicker className="mb-2 w-full text-base" />}
            {officeTools && <ModeSwitch to="office" className="mb-2 w-full justify-start text-base" />}
            <Button variant="outline" className="h-11 w-full justify-start gap-2.5 text-base" onClick={signOut}>
              <LogOut className="size-5" aria-hidden />
              Sign out
            </Button>
          </>
        }
      />
      <PhoneTabBar app="field" label="Field quick navigation" readOnly={viewingAs} todayBadge={problems + review} className="lg:hidden" />
    </>
  )
}
