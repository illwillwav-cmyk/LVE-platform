'use client'

import { useQuery } from '@tanstack/react-query'
import {
  AlertTriangle,
  BookOpen,
  Briefcase,
  Boxes,
  CalendarDays,
  Camera,
  CheckCircle2,
  CheckSquare,
  Home,
  LogOut,
  Menu,
  Settings,
  X,
} from 'lucide-react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { NotificationBell } from '@/components/notification-bell'
import { SaveStatus } from '@/components/save-status'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { fetchSupervisorBadges, supervisorBadgesKey } from '@/lib/field'
import { clearOfflineCache } from '@/lib/offline-cache'
import { createClient } from '@/lib/supabase/client'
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
  { href: '/guides', label: 'Field Guide' },
  { href: '/field/settings', label: 'Settings' },
] as const

const drawerLinks = [
  { href: '/field/schedule', label: 'Schedule', icon: CalendarDays },
  { href: '/field/walks', label: 'Job walks', icon: Camera },
  { href: '/field/inventory', label: 'Inventory', icon: Boxes },
  { href: '/field/jobs', label: 'Jobs', icon: Briefcase },
  { href: '/guides', label: 'Field guide', icon: BookOpen },
  { href: '/field/settings', label: 'Company standards', icon: Settings },
] as const

function isTabActive(pathname: string, href: string, exact = false) {
  return exact ? pathname === href : pathname === href || pathname.startsWith(`${href}/`)
}

// The supervisor's own navigation. It never holds a link into the office app.
export function FieldHeader() {
  const pathname = usePathname()
  const router = useRouter()
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [hash, setHash] = useState('')
  const { data: badges } = useQuery({
    queryKey: supervisorBadgesKey,
    queryFn: () => fetchSupervisorBadges(createClient()),
    refetchInterval: 15_000,
  })
  const problems = badges?.problems ?? 0
  const review = badges?.review ?? 0

  useEffect(() => {
    const sync = () => setHash(window.location.hash)
    sync()
    window.addEventListener('hashchange', sync)
    window.addEventListener('popstate', sync)   // Back between /field#review and /field fires no hashchange
    return () => {
      window.removeEventListener('hashchange', sync)
      window.removeEventListener('popstate', sync)
    }
  }, [pathname])

  useEffect(() => {
    if (!drawerOpen) return
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') setDrawerOpen(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [drawerOpen])

  async function signOut() {
    setDrawerOpen(false)
    clearOfflineCache()
    await lockVault()
    await createClient().auth.signOut()
    router.replace('/login')
    router.refresh()
  }

  const onHome = pathname === '/field'
  const reviewActive = onHome && hash === '#review'
  const homeActive = onHome && !reviewActive
  const tasksActive = isTabActive(pathname, '/field/tasks')
  const problemsActive = isTabActive(pathname, '/field/roadblocks')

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
            <NotificationBell area="field" />
            <Button variant="ghost" className="hidden h-11 text-sm lg:inline-flex" onClick={signOut}>
              Sign out
            </Button>
          </div>
        </nav>
      </header>

      {/* Mobile drawer for secondary tools & sign out */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Supervisor menu">
          <div
            className="fixed inset-0 bg-black/45 backdrop-blur-[1px]"
            onClick={() => setDrawerOpen(false)}
            aria-hidden
          />
          <div className="fixed inset-y-0 right-0 flex w-72 max-w-[85vw] flex-col bg-background shadow-xl">
            <div className="flex h-14 items-center justify-between border-b px-4">
              <span className="text-sm font-semibold text-primary">Field Menu</span>
              <Button
                variant="ghost"
                size="icon"
                className="size-11"
                aria-label="Close menu"
                onClick={() => setDrawerOpen(false)}
              >
                <X className="size-5" aria-hidden />
              </Button>
            </div>
            <div className="flex-1 overflow-y-auto px-3 py-3">
              <div className="flex flex-col gap-0.5">
                {drawerLinks.map(({ href, label, icon: Icon }) => {
                  const active = isTabActive(pathname, href)
                  return (
                    <Link
                      key={href}
                      href={href}
                      onClick={() => setDrawerOpen(false)}
                      aria-current={active ? 'page' : undefined}
                      className={`flex min-h-11 items-center gap-3 rounded-lg px-2.5 py-2 text-base transition-colors ${
                        active ? 'bg-primary/10 font-semibold text-primary' : 'text-foreground hover:bg-muted'
                      }`}
                    >
                      <Icon className="size-5 shrink-0" aria-hidden />
                      <span className="flex-1">{label}</span>
                    </Link>
                  )
                })}
              </div>
            </div>
            <div className="border-t p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
              <Button variant="outline" className="h-11 w-full justify-start gap-2.5 text-base" onClick={signOut}>
                <LogOut className="size-5" aria-hidden />
                Sign out
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Sticky mobile bottom tab bar */}
      <nav
        aria-label="Field quick navigation"
        className="fixed inset-x-0 bottom-0 z-30 border-t bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur supports-[backdrop-filter]:bg-background/85 lg:hidden"
      >
        <div className="grid grid-cols-5">
          <Link
            href="/field"
            onClick={() => setHash('')}
            aria-current={homeActive ? 'page' : undefined}
            className={`flex h-14 flex-col items-center justify-center gap-0.5 px-1 text-[11px] font-medium transition-colors ${
              homeActive ? 'text-primary' : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <Home className={`size-5 ${homeActive ? 'stroke-[2.25]' : ''}`} aria-hidden />
            <span className="truncate">Home</span>
          </Link>

          <Link
            href="/field/tasks"
            aria-current={tasksActive ? 'page' : undefined}
            className={`flex h-14 flex-col items-center justify-center gap-0.5 px-1 text-[11px] font-medium transition-colors ${
              tasksActive ? 'text-primary' : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <CheckSquare className={`size-5 ${tasksActive ? 'stroke-[2.25]' : ''}`} aria-hidden />
            <span className="truncate">Tasks</span>
          </Link>

          <Link
            href="/field/roadblocks"
            aria-current={problemsActive ? 'page' : undefined}
            className={`relative flex h-14 flex-col items-center justify-center gap-0.5 px-1 text-[11px] font-medium transition-colors ${
              problemsActive ? 'text-primary' : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <span className="relative">
              <AlertTriangle className={`size-5 ${problemsActive ? 'stroke-[2.25]' : ''}`} aria-hidden />
              {problems > 0 && (
                <Badge
                  aria-label={`${problems} open`}
                  className="absolute -top-1.5 -right-3 h-4 min-w-4 px-1 text-[10px] leading-none"
                >
                  {problems}
                </Badge>
              )}
            </span>
            <span className="truncate">Problems</span>
          </Link>

          <Link
            href="/field#review"
            onClick={() => setHash('#review')}
            aria-current={reviewActive ? 'page' : undefined}
            className={`relative flex h-14 flex-col items-center justify-center gap-0.5 px-1 text-[11px] font-medium transition-colors ${
              reviewActive ? 'text-primary' : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <span className="relative">
              <CheckCircle2 className={`size-5 ${reviewActive ? 'stroke-[2.25]' : ''}`} aria-hidden />
              {review > 0 && (
                <Badge
                  aria-label={`${review} to review`}
                  className="absolute -top-1.5 -right-3 h-4 min-w-4 px-1 text-[10px] leading-none"
                >
                  {review}
                </Badge>
              )}
            </span>
            <span className="truncate">Review</span>
          </Link>

          <button
            type="button"
            aria-expanded={drawerOpen}
            onClick={() => setDrawerOpen(true)}
            className={`flex h-14 flex-col items-center justify-center gap-0.5 px-1 text-[11px] font-medium transition-colors ${
              drawerOpen ? 'text-primary' : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <Menu className="size-5" aria-hidden />
            <span className="truncate">More</span>
          </button>
        </div>
      </nav>
    </>
  )
}
