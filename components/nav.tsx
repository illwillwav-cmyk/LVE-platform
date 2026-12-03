'use client'

import { useQuery } from '@tanstack/react-query'
import {
  AlertTriangle,
  BookOpen,
  Boxes,
  Briefcase,
  CalendarDays,
  Camera,
  CheckSquare,
  Clock,
  FileText,
  Home,
  Inbox,
  Layers,
  LogOut,
  MapPin,
  Menu,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  TrendingUp,
  ShoppingCart,
  Users,
  KeyRound,
  Wrench,
  X,
} from 'lucide-react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { useEffect, useState, useSyncExternalStore, type ComponentType } from 'react'
import { NotificationBell } from '@/components/notification-bell'
import { QuickSearch, SearchButton } from '@/components/quick-search'
import { SaveStatus } from '@/components/save-status'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { clearOfflineCache } from '@/lib/offline-cache'
import { fetchFromTheFieldCount, fromTheFieldCountKey } from '@/lib/roadblocks'
import { createClient } from '@/lib/supabase/client'
import { lockVault } from '@/lib/vault'

type NavItem = {
  href: string
  label: string
  exact?: boolean
  matchPrefixes: string[]
  icon: ComponentType<{ className?: string }>
  badgeKey?: 'field'
}

type NavGroup = {
  id: string
  label?: string
  items: NavItem[]
}

const navGroups: NavGroup[] = [
  {
    id: 'top',
    items: [
      { href: '/', label: 'Home', exact: true, matchPrefixes: ['/'], icon: Home },
    ],
  },
  {
    id: 'sell',
    label: 'Sell',
    items: [
      { href: '/requests', label: 'Requests', matchPrefixes: ['/requests'], icon: Inbox },
      { href: '/estimates', label: 'Estimates', matchPrefixes: ['/estimates'], icon: FileText },
      { href: '/walks', label: 'Job walks', matchPrefixes: ['/walks'], icon: Camera },
      { href: '/customers', label: 'Customers', matchPrefixes: ['/customers'], icon: Users },
      { href: '/sites', label: 'Sites', matchPrefixes: ['/sites'], icon: MapPin },
    ],
  },
  {
    id: 'run',
    label: 'Run',
    items: [
      { href: '/jobs', label: 'Jobs', matchPrefixes: ['/jobs'], icon: Briefcase },
      { href: '/schedule', label: 'Schedule', matchPrefixes: ['/schedule'], icon: CalendarDays },
      { href: '/service', label: 'Service', matchPrefixes: ['/service'], icon: Wrench },
      { href: '/tasks?assignee=me', label: 'Tasks', matchPrefixes: ['/tasks'], icon: CheckSquare },
      { href: '/roadblocks', label: 'From the field', matchPrefixes: ['/roadblocks'], icon: AlertTriangle, badgeKey: 'field' },
      { href: '/time', label: 'Time', matchPrefixes: ['/time'], icon: Clock },
      { href: '/costs', label: 'Job costs', matchPrefixes: ['/costs'], icon: TrendingUp },
    ],
  },
  {
    id: 'supply',
    label: 'Supply',
    items: [
      { href: '/purchasing', label: 'Purchasing', matchPrefixes: ['/purchasing'], icon: ShoppingCart },
      { href: '/inventory', label: 'Inventory', matchPrefixes: ['/inventory'], icon: Boxes },
    ],
  },
  {
    id: 'library',
    label: 'Library',
    items: [
      { href: '/library/items', label: 'Items', matchPrefixes: ['/library/items'], icon: Package },
      { href: '/library/assemblies', label: 'Assemblies', matchPrefixes: ['/library/assemblies'], icon: Layers },
      { href: '/guides', label: 'Field guide', matchPrefixes: ['/guides'], icon: BookOpen },
    ],
  },
  {
    id: 'bottom',
    items: [
      { href: '/vault', label: 'Vault', matchPrefixes: ['/vault'], icon: KeyRound },
      { href: '/settings', label: 'Settings', matchPrefixes: ['/settings'], icon: Settings },
    ],
  },
]

const SIDEBAR_KEY = 'lve.sidebar'

function readCollapsed(): boolean {
  try {
    return typeof window !== 'undefined' && window.localStorage.getItem(SIDEBAR_KEY) === 'collapsed'
  } catch {
    return false
  }
}

// Read through useSyncExternalStore so the server render (always expanded) and the browser's first render agree;
// reading localStorage in useState made every office page a hydration mismatch once someone collapsed it.
const collapseListeners = new Set<() => void>()
function subscribeCollapsed(f: () => void) {
  collapseListeners.add(f)
  window.addEventListener('storage', f)
  return () => { collapseListeners.delete(f); window.removeEventListener('storage', f) }
}

function writeCollapsed(collapsed: boolean) {
  try {
    window.localStorage.setItem(SIDEBAR_KEY, collapsed ? 'collapsed' : 'expanded')
  } catch {
    // ignore storage errors in restricted browsing modes
  }
  collapseListeners.forEach((f) => f())
}

function isActive(pathname: string, item: NavItem): boolean {
  if (item.exact) return pathname === item.href
  return item.matchPrefixes.some((p) => pathname === p || pathname.startsWith(`${p}/`))
}

export function Nav() {
  const pathname = usePathname()
  const router = useRouter()
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const openSearch = () => setSearchOpen(true)
  const collapsed = useSyncExternalStore(subscribeCollapsed, readCollapsed, () => false)

  const fieldCount = useQuery({
    queryKey: fromTheFieldCountKey,
    queryFn: () => fetchFromTheFieldCount(createClient()),
    refetchInterval: 30_000,
  })

  const me = useQuery({
    queryKey: ['nav', 'me'],
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const db = createClient()
      const uid = (await db.auth.getClaims()).data?.claims.sub
      if (!uid) return { name: '', role: 'office' }
      const { data } = await db.from('profiles').select('full_name, role').eq('id', uid).maybeSingle()
      return { name: data?.full_name ?? '', role: data?.role ?? 'office' }
    },
  })

  useEffect(() => {
    if (!drawerOpen) return
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') setDrawerOpen(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [drawerOpen])

  function toggleCollapsed() {
    writeCollapsed(!collapsed)
  }

  async function signOut() {
    setDrawerOpen(false)
    clearOfflineCache()
    await lockVault()
    await createClient().auth.signOut()
    router.replace('/login')
    router.refresh()
  }

  const fromFieldBadge = fieldCount.data ?? 0

  function renderNavList(opts: { compact: boolean; onNavigate?: () => void }) {
    return (
      <div className="flex flex-1 flex-col gap-3 overflow-y-auto px-2 py-3">
        {navGroups.map((group) => (
          <div key={group.id} className="flex flex-col gap-0.5">
            {group.label && !opts.compact && (
              <p className="px-2.5 pb-0.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                {group.label}
              </p>
            )}
            {group.items.map((item) => {
              const Icon = item.icon
              const active = isActive(pathname, item)
              const count = item.badgeKey === 'field' ? fromFieldBadge : 0
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  title={opts.compact ? item.label : undefined}
                  aria-current={active ? 'page' : undefined}
                  onClick={opts.onNavigate}
                  className={`relative flex min-h-11 items-center gap-2.5 rounded-md px-2.5 text-sm transition-colors lg:min-h-8 ${
                    opts.compact ? 'justify-center px-0' : ''
                  } ${
                    active
                      ? 'border-l-2 border-l-[var(--brand-red)] bg-muted font-medium text-primary'
                      : 'border-l-2 border-l-transparent text-foreground hover:bg-muted'
                  }`}
                >
                  <Icon className="size-4 shrink-0" aria-hidden />
                  {!opts.compact && <span className="min-w-0 flex-1 truncate">{item.label}</span>}
                  {!opts.compact && count > 0 && (
                    <Badge variant="secondary" aria-label={`${count} waiting`} className="ml-auto shrink-0 px-1.5 py-0 text-xs">
                      {count}
                    </Badge>
                  )}
                  {opts.compact && count > 0 && (
                    <span
                      aria-label={`${count} waiting`}
                      className="absolute top-1.5 right-1.5 size-2 rounded-full bg-destructive"
                    />
                  )}
                </Link>
              )
            })}
          </div>
        ))}
      </div>
    )
  }

  return (
    <>
      <QuickSearch open={searchOpen} onOpenChange={setSearchOpen} />
      {/* Below 1024 px: slim top bar with Logo (Home), SaveStatus, Bell, and Menu */}
      <header className="sticky top-0 z-30 border-b-2 border-b-primary bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/85 lg:hidden">
        <nav aria-label="Main navigation" className="flex h-14 items-center gap-2 px-3 sm:px-4">
          <Link href="/" aria-label="Home" className="mr-1 flex h-11 shrink-0 items-center rounded-md">
            {/* eslint-disable-next-line @next/next/no-img-element -- a plain image keeps the page free of loaders */}
            <img src="/logo.png" alt="LVE" className="h-auto max-h-8 w-auto max-w-[40vw]" />
          </Link>
          <div className="ml-auto flex shrink-0 items-center gap-1.5">
            <SaveStatus />
            <SearchButton onOpen={openSearch} />
            <NotificationBell area="office" />
            <Button
              variant="outline"
              size="sm"
              className="h-11 gap-1.5 px-3"
              aria-label="Menu"
              aria-expanded={drawerOpen}
              onClick={() => setDrawerOpen(true)}
            >
              <Menu className="size-4" aria-hidden />
              {/* the word goes below 400 px so the search button fits beside the bell */}
              <span className="hidden min-[400px]:inline">Menu</span>
            </Button>
          </div>
        </nav>
      </header>

      {/* 1024 px and wider: collapsible grouped left sidebar */}
      <aside
        className={`hidden shrink-0 border-r bg-background lg:sticky lg:top-0 lg:flex lg:h-screen lg:flex-col ${
          collapsed ? 'lg:w-14' : 'lg:w-60'
        }`}
      >
        <nav aria-label="Main navigation" className="flex h-full flex-col">
          <div className={`flex h-14 shrink-0 items-center border-b-2 border-b-primary px-2 ${collapsed ? 'justify-center' : 'gap-1.5 px-3'}`}>
            {!collapsed && (
              <Link href="/" className="mr-auto flex h-10 min-w-0 items-center rounded-md">
                {/* eslint-disable-next-line @next/next/no-img-element -- a plain image keeps the page free of loaders */}
                <img src="/logo.png" alt="LVE" className="h-auto max-h-7 w-auto max-w-[130px]" />
              </Link>
            )}
            {!collapsed && <SearchButton onOpen={openSearch} />}
            {!collapsed && <NotificationBell area="office" />}
            <Button
              variant="ghost"
              size="icon"
              className="size-8 shrink-0"
              aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              onClick={toggleCollapsed}
            >
              {collapsed ? <PanelLeftOpen className="size-4" aria-hidden /> : <PanelLeftClose className="size-4" aria-hidden />}
            </Button>
          </div>

          {collapsed && (
            <div className="flex flex-col items-center border-b py-1.5">
              <SearchButton onOpen={openSearch} />
              <NotificationBell area="office" />
            </div>
          )}

          {renderNavList({ compact: collapsed })}

          <div className="mt-auto flex flex-col gap-1.5 border-t p-2.5">
            {!collapsed && <SaveStatus />}
            {!collapsed && me.data?.name && (
              <div className="px-1 text-xs">
                <p className="truncate font-medium text-foreground">{me.data.name}</p>
                <p className="capitalize text-muted-foreground">{me.data.role}</p>
              </div>
            )}
            <Button
              variant="ghost"
              size={collapsed ? 'icon' : 'sm'}
              className={collapsed ? 'mx-auto size-9' : 'w-full justify-start gap-2'}
              aria-label="Sign out"
              onClick={signOut}
            >
              <LogOut className="size-4 shrink-0" aria-hidden />
              {!collapsed && <span>Sign out</span>}
            </Button>
          </div>
        </nav>
      </aside>

      {/* Mobile / tablet full-height Menu sheet */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Navigation menu">
          <div
            className="fixed inset-0 bg-black/45 backdrop-blur-[1px]"
            onClick={() => setDrawerOpen(false)}
            aria-hidden
          />
          <div className="fixed inset-y-0 right-0 flex w-72 max-w-[85vw] flex-col bg-background shadow-xl">
            <div className="flex h-14 shrink-0 items-center justify-between border-b px-4">
              <span className="text-sm font-semibold text-primary">LVE Menu</span>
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

            {renderNavList({ compact: false, onNavigate: () => setDrawerOpen(false) })}

            <div className="border-t p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
              {me.data?.name && (
                <div className="mb-2 px-1 text-xs">
                  <p className="truncate font-medium text-foreground">{me.data.name}</p>
                  <p className="capitalize text-muted-foreground">{me.data.role}</p>
                </div>
              )}
              <Button variant="outline" className="h-11 w-full justify-start gap-2.5" onClick={signOut}>
                <LogOut className="size-4" aria-hidden />
                Sign out
              </Button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
