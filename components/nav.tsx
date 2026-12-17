'use client'

import { useQuery } from '@tanstack/react-query'
import {
  ChevronDown, ClipboardCheck, Ellipsis, Flag, HardHat, LogOut, Map as MapIcon, Menu, PanelLeftClose, PanelLeftOpen, Pin, PinOff, TrendingUp, X,
} from 'lucide-react'
import Link from 'next/link'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { Suspense, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { Kbd } from '@/components/kbd'
import { ModeSwitch } from '@/components/mode-switch'
import { NotificationBell } from '@/components/notification-bell'
import { QuickSearch, SearchButton } from '@/components/quick-search'
import { SaveStatus } from '@/components/save-status'
import { BrandMark, ShellHeader } from '@/components/shell-header'
import { usePerms } from '@/components/perms'
import { Button } from '@/components/ui/button'
import { clearOfflineCache } from '@/lib/offline-cache'
import { jobLabel } from '@/lib/job-common'
import { JOB_GROUPS, jobSection } from '@/lib/job-sections'
import {
  goHref, isActive, isTypingTarget, navFor, openJobId, parsePins, PINS_KEY, splitNav, togglePin, type MainNavItem, type PinnedJob,
} from '@/lib/shell'
import { fetchFromTheFieldCount, fromTheFieldCountKey } from '@/lib/roadblocks'
import { createClient } from '@/lib/supabase/client'
import { lockVault } from '@/lib/vault'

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
const storeListeners = new Set<() => void>()
function subscribeStore(f: () => void) {
  storeListeners.add(f)
  window.addEventListener('storage', f)
  return () => { storeListeners.delete(f); window.removeEventListener('storage', f) }
}

function writeCollapsed(collapsed: boolean) {
  try {
    window.localStorage.setItem(SIDEBAR_KEY, collapsed ? 'collapsed' : 'expanded')
  } catch {
    // ignore storage errors in restricted browsing modes
  }
  storeListeners.forEach((f) => f())
}

function readPinsRaw(): string | null {
  try {
    return window.localStorage.getItem(PINS_KEY)
  } catch {
    return null
  }
}

function writePins(pins: PinnedJob[]) {
  try {
    window.localStorage.setItem(PINS_KEY, JSON.stringify(pins))
  } catch {
    // ignore storage errors in restricted browsing modes
  }
  storeListeners.forEach((f) => f())
}

const JOB_ICONS: Record<string, typeof Flag> = { overview: Flag, 'plan-group': MapIcon, money: TrendingUp, field: HardHat, closeout: ClipboardCheck }
const linkClass = (active: boolean, compact = false) =>
  `relative flex min-h-11 items-center gap-2.5 rounded-[7px] px-2.5 text-sm transition-colors lg:pointer-fine:min-h-[34px] ${
    compact ? 'justify-center px-0' : ''
  } ${active ? 'bg-surface font-semibold text-ink shadow-[var(--shadow-card)]' : 'font-medium text-ink2 hover:bg-black/4'}`
const labelClass = 'flex items-center gap-1.5 px-2.5 pt-4 pb-1.5 text-[11px] font-semibold tracking-[.06em] text-ink-muted uppercase'

/** The job open in the page: its number and title, a pin, and its groups of sections (the page's own tabs). */
function JobSection({ id, pinned, onTogglePin, onNavigate }: {
  id: string; pinned: boolean; onTogglePin: (job: PinnedJob) => void; onNavigate?: () => void
}) {
  const params = useSearchParams()
  const job = useQuery({
    queryKey: ['nav', 'job', id],
    staleTime: 60_000,
    queryFn: async () => (await createClient().from('jobs').select('job_number, phase_no, title, kind').eq('id', id).maybeSingle()).data,
  })
  const number = job.data ? jobLabel(job.data.job_number, job.data.phase_no) : null
  // the page hides Closeout on a service call; until the job loads it stays hidden here too
  const groups = JOB_GROUPS.filter((g) => job.data?.kind === 'install' || g.id !== 'closeout')
  const current = jobSection(params.get('tab') ?? undefined, groups).group.id
  return (
    <>
      <div className={labelClass}>
        <span aria-hidden className="size-2 shrink-0 rounded-[2px] bg-navy" />
        <span className="min-w-0 flex-1 truncate">
          {number ? <><span className="font-mono tracking-normal normal-case">{number}</span> {job.data!.title}</> : 'This job'}
        </span>
        {number && (
          <button
            type="button"
            aria-label={pinned ? 'Unpin this job' : 'Pin this job'}
            aria-pressed={pinned}
            title={pinned ? 'Unpin this job' : 'Pin this job (this computer only)'}
            onClick={() => onTogglePin({ id, label: `${number} ${job.data!.title}` })}
            className="-my-1 grid size-7 shrink-0 place-items-center rounded-md text-ink-muted hover:bg-black/4 hover:text-ink pointer-coarse:size-11"
          >
            {pinned ? <PinOff className="size-3.5" aria-hidden /> : <Pin className="size-3.5" aria-hidden />}
          </button>
        )}
      </div>
      {groups.map((g) => {
        const Icon = JOB_ICONS[g.id]
        const active = current === g.id
        return (
          <Link
            key={g.id}
            href={g.id === 'overview' ? `/jobs/${id}` : `/jobs/${id}?tab=${g.id}`}
            aria-current={active ? 'page' : undefined}
            onClick={onNavigate}
            className={`${linkClass(active)} pl-7`}
          >
            <Icon className={`size-4 shrink-0 ${active ? 'text-navy' : ''}`} aria-hidden />
            <span className="min-w-0 flex-1 truncate">{g.label}</span>
          </Link>
        )
      })}
    </>
  )
}

export function Nav() {
  const perms = usePerms()
  const { main: mainItems, more: moreGroups } = useMemo(() => splitNav(navFor(perms)), [perms])
  const pathname = usePathname()
  const router = useRouter()
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const openSearch = () => setSearchOpen(true)
  const collapsed = useSyncExternalStore(subscribeStore, readCollapsed, () => false)
  const pinsRaw = useSyncExternalStore(subscribeStore, readPinsRaw, () => null)
  const pins = useMemo(() => parsePins(pinsRaw), [pinsRaw])
  const jobId = openJobId(pathname)

  // "Other pages" starts closed, and opens by itself whenever you land on a page that lives in it.
  const inMore = moreGroups.some((g) => g.items.some((i) => isActive(pathname, i)))
  const [more, setMore] = useState({ open: inMore, path: pathname })
  if (more.path !== pathname) setMore({ open: more.open || inMore, path: pathname })

  // G then H / J / S / E jumps to a main page (the hints beside them). Not while typing or with a dialog open.
  useEffect(() => {
    let gAt = -Infinity
    function onKey(e: KeyboardEvent) {
      if (e.metaKey || e.ctrlKey || e.altKey || isTypingTarget(e.target)) return
      if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return
      if (e.key.toLowerCase() === 'g') { gAt = e.timeStamp; return }
      const href = e.timeStamp - gAt < 1000 ? goHref(e.key) : undefined
      gAt = -Infinity
      if (!href) return
      e.preventDefault()
      router.push(href)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [router])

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

  // The drawer is modal: focus starts on Close, Tab stays inside, Escape closes, the page behind doesn't scroll,
  // and focus goes back to Menu when it closes.
  const menuButton = useRef<HTMLButtonElement>(null)
  const drawer = useRef<HTMLDivElement>(null)
  const wasOpen = useRef(false)
  // The drawer is lg:hidden but stays mounted; close it when the viewport grows to lg (iPad rotated) so it stops locking scroll and reading as an open dialog.
  useEffect(() => {
    const m = matchMedia('(min-width: 1024px)')
    const f = () => m.matches && setDrawerOpen(false)
    m.addEventListener('change', f)
    return () => m.removeEventListener('change', f)
  }, [])
  useEffect(() => {
    if (!drawerOpen) {
      if (wasOpen.current) menuButton.current?.focus()
      wasOpen.current = false
      return
    }
    wasOpen.current = true
    drawer.current?.querySelector<HTMLElement>('[aria-label="Close menu"]')?.focus()
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') setDrawerOpen(false)
      if (e.key !== 'Tab' || !drawer.current) return
      const all = [...drawer.current.querySelectorAll<HTMLElement>('a[href], button:not([disabled])')]
      const first = all[0]
      const last = all[all.length - 1]
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus() }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus() }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      document.body.style.overflow = overflow
    }
  }, [drawerOpen])

  function toggleCollapsed() {
    writeCollapsed(!collapsed)
  }

  async function signOut() {
    setDrawerOpen(false)
    clearOfflineCache()
    await lockVault()
    await createClient().auth.signOut({ scope: 'local' })
    router.replace('/login')
    router.refresh()
  }

  const fromFieldBadge = fieldCount.data ?? 0

  function renderLink(item: MainNavItem, opts: { compact: boolean; onNavigate?: () => void }) {
    const Icon = item.icon
    // on a job page the job section below holds the one current row, as in the mockup
    const active = isActive(pathname, item) && !(jobId && !opts.compact && item.href === '/jobs')
    const count = item.badgeKey === 'field' ? fromFieldBadge : 0
    return (
      <Link
        key={item.href}
        href={item.href}
        title={opts.compact ? item.label : undefined}
        aria-current={active ? 'page' : undefined}
        onClick={opts.onNavigate}
        className={linkClass(active, opts.compact)}
      >
        <Icon className={`size-4 shrink-0 ${active ? 'text-navy' : ''}`} aria-hidden />
        {/* compact: the label stays for screen readers and getByRole, only the eye loses it */}
        <span className={opts.compact ? 'sr-only' : 'min-w-0 flex-1 truncate'}>{item.label}</span>
        {/* aria-hidden: the hint must not join the link's name ("Home", not "Home G H") */}
        {!opts.compact && item.goKey && <span aria-hidden className="ml-auto pointer-coarse:hidden"><Kbd className="opacity-80">G {item.goKey}</Kbd></span>}
        {!opts.compact && count > 0 && (
          <span aria-label={`${count} waiting`} className="ml-auto shrink-0 rounded-[9px] bg-[var(--brand-red)] px-1.5 py-px font-mono text-[11px] font-semibold text-white">
            {count}
          </span>
        )}
        {opts.compact && count > 0 && (
          <span
            aria-label={`${count} waiting`}
            className="absolute top-1.5 right-1.5 size-2 rounded-full bg-[var(--brand-red)]"
          />
        )}
      </Link>
    )
  }

  function renderNavList(opts: { compact: boolean; onNavigate?: () => void }) {
    return (
      <div className="flex flex-1 flex-col gap-px overflow-y-auto px-2 pt-2.5 pb-3">
        {mainItems.map((item) => renderLink(item, opts))}

        {!opts.compact && jobId && (
          <Suspense fallback={null}>
            <JobSection
              id={jobId}
              pinned={pins.some((p) => p.id === jobId)}
              onTogglePin={(job) => writePins(togglePin(pins, job))}
              onNavigate={opts.onNavigate}
            />
          </Suspense>
        )}

        {!opts.compact && pins.length > 0 && (
          <>
            <p className={labelClass}>Pinned</p>
            {pins.map((p) => {
              const active = jobId === p.id
              return (
                <Link key={p.id} href={`/jobs/${p.id}`} aria-current={active ? 'page' : undefined} onClick={opts.onNavigate} className={linkClass(active)}>
                  <span aria-hidden className="size-2 shrink-0 rounded-[2px] bg-navy/60" />
                  <span className="min-w-0 flex-1 truncate">{p.label}</span>
                </Link>
              )
            })}
          </>
        )}

        {opts.compact && <div aria-hidden className="mx-2 my-2 border-t border-line" />}
        {/* Not named "More": estimate pages have their own "More" menu button, and the two would clash. */}
        <button
          type="button"
          aria-expanded={more.open}
          title={opts.compact ? 'Other pages' : undefined}
          onClick={() => setMore({ open: !more.open, path: pathname })}
          className={`${linkClass(false, opts.compact)} ${opts.compact ? '' : 'mt-3'} w-full text-left`}
        >
          {opts.compact ? <Ellipsis className="size-4 shrink-0" aria-hidden /> : null}
          <span className={opts.compact ? 'sr-only' : 'min-w-0 flex-1 truncate'}>Other pages</span>
          {!opts.compact && <ChevronDown className={`size-4 shrink-0 text-ink-muted transition-transform ${more.open ? '' : '-rotate-90'}`} aria-hidden />}
        </button>
        {more.open && moreGroups.map((group) => (
          <div key={group.id} className="flex flex-col gap-px">
            {group.label && !opts.compact && <p className={labelClass}>{group.label}</p>}
            {group.label && opts.compact && <div aria-hidden className="mx-2 my-2 border-t border-line" />}
            {group.items.map((item) => renderLink(item, opts))}
          </div>
        ))}
      </div>
    )
  }

  return (
    <>
      <QuickSearch open={searchOpen} onOpenChange={setSearchOpen} />
      {/* Below 1024 px: navy top bar with the wordmark (Home), SaveStatus, Search, Bell, and Menu */}
      <header className="sticky top-0 z-30 bg-navy-dd text-white lg:hidden">
        <nav aria-label="Main navigation" className="flex h-14 items-center gap-2 px-3 sm:px-4">
          <Link href="/" aria-label="Home" className="mr-1 flex h-11 min-w-0 shrink items-center rounded-md">
            <BrandMark />
          </Link>
          <div className="ml-auto flex shrink-0 items-center gap-1.5 text-[#c9d2ea] [&_[role=status]]:text-[#c3cce4] [&_button]:hover:bg-white/10 [&_button]:hover:text-white">
            <SaveStatus />
            <SearchButton onOpen={openSearch} />
            <NotificationBell area="office" />
            <Button
              ref={menuButton}
              variant="ghost"
              className="h-11 min-w-11 gap-1.5 border border-white/14 px-3"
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

      <ShellHeader onOpenSearch={openSearch} name={me.data?.name ?? ''} role={me.data?.role ?? 'office'} onSignOut={signOut} />

      {/* 1024 px and wider: the collapsible grouped sidebar under the header */}
      <aside className={`hidden shrink-0 border-r border-line bg-sunken lg:block ${collapsed ? 'lg:w-14' : 'lg:w-[212px]'}`}>
        {/* The header scrolls away (estimate pages keep their own sticky bars at top 0), so the nav sticks at the
            top, as tall as the first screen under the header. */}
        <nav aria-label="Main navigation" className="sticky top-0 flex h-[calc(100dvh-3rem)] flex-col">
          {renderNavList({ compact: collapsed })}

          <div className="mt-auto flex flex-col gap-1.5 border-t border-line p-2.5">
            {!collapsed && <SaveStatus />}
            {/* Red, as in the mockup: leaving for the field app is the one loud button in the sidebar. */}
            {collapsed ? <ModeSwitch to="field" iconOnly className="mx-auto border-transparent bg-brand-red text-white hover:bg-brand-red/90 hover:text-white" /> : <ModeSwitch to="field" className="w-full justify-center font-semibold border-transparent bg-brand-red text-white hover:bg-brand-red/90 hover:text-white" />}
            {/* Sign out and the collapse toggle share a row, so the list keeps the height an 800 px laptop needs */}
            <div className={`flex items-center gap-1 ${collapsed ? 'flex-col' : ''}`}>
              <Button
                variant="ghost"
                size={collapsed ? 'icon' : 'sm'}
                className={collapsed ? 'size-9 hover:bg-black/4 pointer-coarse:size-11' : 'flex-1 justify-start gap-2 text-ink2 hover:bg-black/4 pointer-coarse:h-11'}
                aria-label="Sign out"
                onClick={signOut}
              >
                <LogOut className="size-4 shrink-0" aria-hidden />
                {!collapsed && <span>Sign out</span>}
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className="size-9 shrink-0 text-ink-muted hover:bg-black/4 pointer-coarse:size-11"
                aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
                title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
                onClick={toggleCollapsed}
              >
                {collapsed ? <PanelLeftOpen className="size-4" aria-hidden /> : <PanelLeftClose className="size-4" aria-hidden />}
              </Button>
            </div>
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
          <div ref={drawer} className="fixed inset-y-0 right-0 flex w-72 max-w-[85vw] flex-col bg-sunken shadow-[var(--shadow-pop)]">
            <div className="flex h-14 shrink-0 items-center justify-between border-b border-line px-4">
              <span className="text-sm font-semibold text-navy">LVE Menu</span>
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

            <div className="border-t border-line p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
              {me.data?.name && (
                <div className="mb-2 px-1 text-xs">
                  <p className="truncate font-medium text-ink">{me.data.name}</p>
                  <p className="capitalize text-ink-muted">{me.data.role}</p>
                </div>
              )}
              <ModeSwitch to="field" className="mb-2 w-full justify-center font-semibold border-transparent bg-brand-red text-white hover:bg-brand-red/90 hover:text-white" />
              <Button variant="outline" className="h-11 w-full justify-start gap-2.5 bg-surface" onClick={signOut}>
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
