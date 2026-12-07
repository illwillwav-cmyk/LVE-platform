'use client'

import { cn } from 'cn'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { CARD_ROW, CARD_ROWS, PageHead, StudioCard } from '@/components/ui/studio-page'
import { visibleGroups } from '@/lib/settings-nav'

const RAIL_ROW = 'flex h-[34px] items-center rounded-[7px] px-3 text-[13px] font-medium text-ink2 hover:bg-surface/70 aria-[current=page]:bg-surface aria-[current=page]:text-ink aria-[current=page]:shadow-card pointer-coarse:h-11 pointer-coarse:text-base'
const TRAY_CHIP = 'inline-flex min-h-11 shrink-0 items-center rounded-full border border-line bg-surface px-3.5 text-base font-medium whitespace-nowrap text-ink2 aria-[current=page]:border-[#b9c7e8] aria-[current=page]:bg-navy-50 aria-[current=page]:text-navy'

const active = (path: string, href: string) => path === href || path.startsWith(`${href}/`)

/** Settings: the page head, a rail at lg (a tray that scrolls in itself from sm, a back link on a phone) and the section. */
export function SettingsShell({ canManage, children }: { canManage: boolean; children: React.ReactNode }) {
  const path = usePathname()
  const groups = visibleGroups(canManage)
  const index = path === '/settings'
  // the person page (their name) and the email setup notes have their own head
  const ownHead = path.startsWith('/settings/people/') || path === '/settings/email-setup'
  return (
    <>
      {!ownHead && <PageHead eyebrow="Company, people and rules" title="Settings" />}
      <div className="flex min-w-0 flex-col gap-4 lg:grid lg:grid-cols-[220px_minmax(0,1fr)] lg:items-start">
        {/* a div, not <nav>: globals.css caps every `nav a` at 40 px on touch, and these rows are 44 */}
        <div role="navigation" aria-label="Settings sections" className="min-w-0 max-lg:contents">
          <div className="hidden rounded-[12px] border border-line bg-sunken p-1.5 shadow-card lg:sticky lg:top-4 lg:block">
            {groups.map((g) => (
              <div key={g.label} className="mb-1 last:mb-0">
                <p className="px-3 pt-1.5 pb-1 text-[11px] font-semibold tracking-[.06em] text-ink-muted uppercase">{g.label}</p>
                {g.sections.map((s) => (
                  <Link key={s.href} href={s.href} aria-current={active(path, s.href) ? 'page' : undefined} className={RAIL_ROW}>{s.label}</Link>
                ))}
              </div>
            ))}
          </div>
          {!index && (
            <>
              <div className="hidden min-w-0 gap-2 overflow-x-auto pb-1 sm:flex lg:hidden">
                {groups.flatMap((g) => g.sections).map((s) => (
                  <Link key={s.href} href={s.href} aria-current={active(path, s.href) ? 'page' : undefined} className={TRAY_CHIP}>{s.label}</Link>
                ))}
              </div>
              <Link href="/settings" className="inline-flex min-h-11 items-center gap-1 self-start text-base font-medium text-navy sm:hidden">
                <ChevronLeft className="size-5" aria-hidden />Settings
              </Link>
            </>
          )}
        </div>
        <div className="flex min-w-0 max-w-[960px] flex-col gap-4">{children}</div>
      </div>
    </>
  )
}

/** /settings: one card per group, a 52 px row per section (the phone's way in; the rail repeats it on a wide screen). */
export function SettingsIndex({ canManage }: { canManage: boolean }) {
  return (
    <div className="grid gap-4 md:grid-cols-2">
      {visibleGroups(canManage).map((g) => (
        <StudioCard key={g.label} title={g.label}>
          <ul className={CARD_ROWS}>
            {g.sections.map((s) => (
              <li key={s.href}>
                <Link href={s.href} className={cn(CARD_ROW, 'min-h-[52px] hover:bg-sunken/60')}>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold text-ink max-sm:text-base">{s.label}</span>
                    <span className="block text-xs text-ink-muted max-sm:text-base">{s.hint}</span>
                  </span>
                  <ChevronRight className="size-4 shrink-0 text-ink-muted" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </StudioCard>
      ))}
    </div>
  )
}
