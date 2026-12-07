// The office shell's data and pure logic (sidebar, header crumb, ⌘K palette), kept here so vitest can test it.
import {
  AlertTriangle, BookOpen, Boxes, Briefcase, CalendarDays, Camera, CheckSquare, Clock, FileText, Home, Inbox, KeyRound, Layers,
  MapPin, Package, Settings, ShoppingCart, TrendingUp, Users, Wrench, type LucideIcon,
} from 'lucide-react'
import type { Permission } from '@/lib/permissions'

export type NavItem = {
  href: string
  label: string
  exact?: boolean
  matchPrefixes: string[]
  icon: LucideIcon
  badgeKey?: 'field'
}

export type NavGroup = {
  id: string
  label?: string
  items: NavItem[]
}

export const navGroups: NavGroup[] = [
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

export function isActive(pathname: string, item: NavItem): boolean {
  if (item.exact) return pathname === item.href
  return item.matchPrefixes.some((p) => pathname === p || pathname.startsWith(`${p}/`))
}

// The mockup's slim sidebar: these first, in this order, with their G-then-letter keys; the rest sit under "Other pages".
// From the field stands in for the mockup's Inbox: it is the office's list of things waiting, with the red count.
const MAIN: [href: string, goKey?: string][] = [['/', 'H'], ['/jobs', 'J'], ['/schedule', 'S'], ['/estimates', 'E'], ['/roadblocks']]

export type MainNavItem = NavItem & { goKey?: string }

// Pages a permission switches off (spec section 6). The database decides; this only hides the link.
const NAV_GATES: Record<string, (has: (p: Permission) => boolean) => boolean> = {
  '/estimates': (has) => has('money.costs') && has('money.labor') && has('money.sell'),   // estimate rows mix all three
  '/costs': (has) => has('money.costs') && has('money.labor'),
  '/purchasing': (has) => has('purchasing.requests') || has('purchasing.po'),
}

/** Whether a gated page is open to this set (pages without a gate always are). */
export const pageAllowed = (href: string, perms: ReadonlySet<Permission>) => NAV_GATES[href]?.((p) => perms.has(p)) ?? true

/** The nav as this person sees it: gated pages dropped, empty groups dropped. */
export function navFor(perms: ReadonlySet<Permission>, groups: NavGroup[] = navGroups): NavGroup[] {
  const has = (p: Permission) => perms.has(p)
  return groups.map((g) => ({ ...g, items: g.items.filter((i) => NAV_GATES[i.href]?.(has) ?? true) })).filter((g) => g.items.length > 0)
}

/** The short main list and the groups left for "Other pages" (empty groups dropped). Every item lands in exactly one. */
export function splitNav(groups: NavGroup[] = navGroups): { main: MainNavItem[]; more: NavGroup[] } {
  const items = groups.flatMap((g) => g.items)
  const main = MAIN.flatMap(([href, goKey]) => items.filter((i) => i.href === href).map((i) => ({ ...i, goKey })))
  const more = groups
    .map((g) => ({ ...g, items: g.items.filter((i) => !MAIN.some(([href]) => href === i.href)) }))
    .filter((g) => g.items.length > 0)
  return { main, more }
}

/** Where G then this key goes, if anywhere. */
export function goHref(key: string): string | undefined {
  return MAIN.find(([, k]) => k === key.toUpperCase())?.[0]
}

/** The job open in the office app (/jobs/<id>, any sub-path), or null. */
export function openJobId(pathname: string): string | null {
  const m = /^\/jobs\/([^/?#]+)/.exec(pathname)
  return m ? decodeURIComponent(m[1]) : null
}

// Pinned jobs live in this browser only (no per-user column yet).
export type PinnedJob = { id: string; label: string }
export const PINS_KEY = 'lve.pinned-jobs'

/** Pins from storage; anything malformed is dropped rather than breaking the sidebar. */
export function parsePins(raw: string | null): PinnedJob[] {
  try {
    const v: unknown = JSON.parse(raw ?? '[]')
    if (!Array.isArray(v)) return []
    return v.filter((p): p is PinnedJob => typeof p?.id === 'string' && typeof p?.label === 'string')
  } catch {
    return []
  }
}

/** Pin the job if it is not pinned, unpin it if it is. */
export function togglePin(pins: PinnedJob[], job: PinnedJob): PinnedJob[] {
  return pins.some((p) => p.id === job.id) ? pins.filter((p) => p.id !== job.id) : [...pins, job]
}

const allItems = () => navGroups.flatMap((g) => g.items.map((item) => ({ group: g, item })))

/** The header crumb: the active item's group label and its own label. */
export function crumbFor(pathname: string): { section?: string; page: string } {
  const hit = allItems().find(({ item }) => isActive(pathname, item))
  if (!hit) return { page: 'LVE' }
  return hit.group.label ? { section: hit.group.label, page: hit.item.label } : { page: hit.item.label }
}

export type PaletteCommand = { id: string; label: string; href: string; group: 'Go to'; icon: LucideIcon }

/** One "Go to" command per nav item, in sidebar order. */
export function paletteCommands(perms?: ReadonlySet<Permission>): PaletteCommand[] {
  const shown = perms ? new Set(navFor(perms).flatMap((g) => g.items.map((i) => i.href))) : null
  return allItems().filter(({ item }) => !shown || shown.has(item.href)).map(({ item }) => ({
    id: `go:${item.href}`, label: item.label, href: item.href, group: 'Go to', icon: item.icon,
  }))
}

/** Case-insensitive match on the start of the label or of any word in it; blank text keeps every command. */
export function filterCommands(cmds: PaletteCommand[], text: string): PaletteCommand[] {
  const t = text.trim().toLowerCase()
  if (!t) return cmds
  // Word starts, so "est" finds Estimates but not Requests.
  return cmds.filter((c) => {
    const label = c.label.toLowerCase()
    return label.startsWith(t) || label.split(/\s+/).some((w) => w.startsWith(t))
  })
}

export function shortcutLabel(platform: string): '⌘K' | 'Ctrl K' {
  return /Mac|iPhone|iPad/.test(platform) ? '⌘K' : 'Ctrl K'
}

/** A key typed here is text, not a shortcut: a field, or a grid cell (AG Grid starts editing on a typed key). */
export function isTypingTarget(target: EventTarget | null): boolean {
  const el = target as { tagName?: string; isContentEditable?: boolean; closest?: (s: string) => unknown } | null
  if (!el) return false
  return !!el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName ?? '')
    || !!el.closest?.('[role="grid"], [role="treegrid"]')
}
