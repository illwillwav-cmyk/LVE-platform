'use client'

import { BookOpen, Boxes, Briefcase, CalendarDays, LogOut } from 'lucide-react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { NotificationBell } from '@/components/notification-bell'
import { SaveStatus } from '@/components/save-status'
import { Button } from '@/components/ui/button'
import { clearOfflineCache } from '@/lib/offline-cache'
import { createClient } from '@/lib/supabase/client'
import { lockVault } from '@/lib/vault'

const tabs = [
  { href: '/my', label: 'My Jobs', icon: Briefcase, exact: true },
  { href: '/my/schedule', label: 'Schedule', icon: CalendarDays, exact: false },
  { href: '/my/inventory', label: 'Inventory', icon: Boxes, exact: false },
  { href: '/guides', label: 'Field Guide', icon: BookOpen, exact: false },
] as const

function isTabActive(pathname: string, href: string, exact: boolean) {
  if (exact) return pathname === href || pathname.startsWith('/my/jobs')
  return pathname === href || pathname.startsWith(`${href}/`)
}

// The tech's own navigation. It never holds a link into the office app.
export function TechHeader() {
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
        <nav aria-label="Tech navigation" className="flex h-14 items-center gap-1 px-3">
          <Link href="/my" aria-label="Home" className="mr-1 flex h-11 shrink-0 items-center rounded-md">
            {/* eslint-disable-next-line @next/next/no-img-element -- a plain image keeps the page free of loaders */}
            <img src="/logo.png" alt="LVE" className="h-auto max-h-7 w-auto max-w-[40vw]" />
          </Link>

          {/* Tablet/desktop inline links */}
          <div className="hidden items-center gap-1 md:flex">
            {tabs.map(({ href, label, exact }) => (
              <Link
                key={href}
                href={href}
                aria-current={isTabActive(pathname, href, exact) ? 'page' : undefined}
                className="flex h-11 shrink-0 items-center rounded-md px-3 text-sm font-medium hover:bg-muted aria-[current=page]:bg-muted aria-[current=page]:text-primary aria-[current=page]:shadow-[inset_0_-2px_0_var(--brand-red)]"
              >
                {label}
              </Link>
            ))}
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

      {/* Sticky mobile bottom tab bar */}
      <nav
        aria-label="Tech quick navigation"
        className="fixed inset-x-0 bottom-0 z-30 border-t bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur supports-[backdrop-filter]:bg-background/85 md:hidden"
      >
        <div className="grid grid-cols-4">
          {tabs.map(({ href, label, icon: Icon, exact }) => {
            const active = isTabActive(pathname, href, exact)
            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? 'page' : undefined}
                className={`flex h-14 flex-col items-center justify-center gap-0.5 px-1 text-xs font-medium transition-colors ${
                  active ? 'text-primary' : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <Icon className={`size-5 ${active ? 'stroke-[2.25]' : ''}`} aria-hidden />
                <span>{label}</span>
              </Link>
            )
          })}
        </div>
      </nav>
    </>
  )
}
