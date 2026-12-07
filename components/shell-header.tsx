'use client'

import { LogOut, Search } from 'lucide-react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useSyncExternalStore } from 'react'
import { Kbd } from '@/components/kbd'
import { NotificationBell } from '@/components/notification-bell'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { crumbFor, shortcutLabel } from '@/lib/shell'

/** The white logo for the navy header. Replace public/logo-white.svg with your own. */
export function BrandMark({ className = '' }: { className?: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- a plain image keeps the header free of loaders
    <img src="/logo-white.svg" alt="LVE" className={`block h-auto w-[180px] max-w-[42vw] lg:w-[210px] ${className}`} />
  )
}

const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('') || '?'
const noop = () => () => {}

/** The office header on 1024 px and wider (Nav draws the phone/tablet bar): wordmark, crumb, ⌘K trigger, bell, account.
 *  Not sticky on purpose: estimate pages pin their own totals bar at top 0, which a sticky header would cover. */
export function ShellHeader({ onOpenSearch, name, role, onSignOut }: {
  onOpenSearch: () => void; name: string; role: string; onSignOut: () => void
}) {
  const crumb = crumbFor(usePathname())
  // The server can't know the platform, so it renders "Ctrl K" and a Mac swaps in "⌘K" after hydrating.
  const keys = useSyncExternalStore(noop, () => shortcutLabel(navigator.platform), () => 'Ctrl K')
  return (
    <header className="hidden h-12 min-w-0 items-center gap-2.5 bg-navy-dd pr-2.5 pl-4 text-white lg:col-span-2 lg:flex">
      <Link href="/" aria-label="Home" className="flex shrink-0 items-center gap-2 rounded-md text-[13px] font-bold tracking-[.08em]">
        <BrandMark />
        <span className="rounded-[4px] bg-[var(--brand-red)] px-1.5 py-0.5 text-[10px] tracking-[.06em]">LVE</span>
      </Link>
      <nav aria-label="Breadcrumb" className="min-w-0 truncate text-[13px] text-[#c3cce4]">
        <span aria-hidden className="mr-2.5 ml-1 text-[#5e6f9c]">/</span>
        {crumb.section && <>{crumb.section}<span aria-hidden className="mx-1.5 text-[#5e6f9c]">›</span></>}
        <span aria-current="page" className="font-medium text-white">{crumb.page}</span>
      </nav>
      <button
        type="button"
        aria-label="Search (Ctrl+K)"
        title={`Search (${keys})`}
        onClick={onOpenSearch}
        className="ml-auto flex h-8 pointer-coarse:h-11 w-[300px] max-w-[40%] min-w-0 shrink items-center gap-2 rounded-lg border border-white/14 bg-white/8 pr-1.5 pl-2.5 text-[13px] text-[#c9d2ea] hover:bg-white/12"
      >
        <Search className="size-4 shrink-0" aria-hidden />
        <span className="min-w-0 flex-1 truncate text-left">Search or jump to…</span>
        <Kbd className="border-white/16 bg-white/10 text-[#dfe5f3] shadow-none">{keys}</Kbd>
      </button>
      <div className="flex shrink-0 items-center text-[#c9d2ea] [&_button]:hover:bg-white/10 [&_button]:hover:text-white">
        <NotificationBell area="office" />
      </div>
      <DropdownMenu>
        <DropdownMenuTrigger
          aria-label={`Account menu: ${name || 'you'}`}
          className="grid size-11 shrink-0 place-items-center rounded-lg hover:bg-white/10"
        >
          <span className="grid size-7 place-items-center rounded-full bg-[#334d8f] text-[11px] font-semibold text-white">{initials(name)}</span>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          <div className="px-1.5 py-1 text-xs">
            <p className="truncate font-medium text-foreground">{name}</p>
            <p className="capitalize text-ink-muted">{role}</p>
          </div>
          <DropdownMenuSeparator />
          <DropdownMenuItem className="min-h-9" onClick={onSignOut}>
            <LogOut aria-hidden />
            Sign out
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </header>
  )
}
