'use client'

import { AlertTriangle, Briefcase, Map as MapIcon, MapPin, Package, Plus, Sun } from 'lucide-react'
import Link from 'next/link'
import { usePathname, useSearchParams } from 'next/navigation'
import { useQuery } from '@tanstack/react-query'
import { Suspense, useEffect, useState } from 'react'
import { NotificationBell } from '@/components/notification-bell'
import { meQuery, useMyOpenEntry } from '@/components/tech/check-in-card'
import { TechSheet } from '@/components/tech/ui/sheet'
import { keepParams, phoneTabs, quickActions, type PhoneApp, type QuickAction } from '@/lib/phone-nav'

// Crew-safe: no money import. The Studio phone tab bar for the field and tech apps: Today / Jobs / red + / Plans / Inbox.
const TAB_ICON = { today: Sun, jobs: Briefcase, plans: MapIcon } as const
const ACTION_ICON = { problem: AlertTriangle, material: Package, pin: MapPin } as const

const hashOf = (href: string) => (href.includes('#') ? href.slice(href.indexOf('#')) : '')

type Props = {
  app: PhoneApp
  label: 'Field quick navigation' | 'Tech quick navigation'
  readOnly: boolean
  todayBadge?: number
  className: string
}

// useSearchParams needs a Suspense boundary, or the layout opts out of static rendering (Next 16 build error).
export function PhoneTabBar(props: Props) {
  return (
    <Suspense fallback={null}>
      <Bar {...props} />
    </Suspense>
  )
}

function Bar({ app, label, readOnly, todayBadge, className }: Props) {
  const pathname = usePathname()
  const params = useSearchParams()
  const view = params?.get('view') ?? null
  const [hash, setHash] = useState('')
  const [quickOpen, setQuickOpen] = useState(false)
  // The tech's red + on Today acts on the job they are checked in at (cached, so offline too).
  const { data: me } = useQuery({ ...meQuery, enabled: app === 'tech' && !readOnly })
  const open = useMyOpenEntry(app === 'tech' && !readOnly ? me || undefined : undefined)

  useEffect(() => {
    const sync = () => setHash(window.location.hash)
    sync()
    window.addEventListener('hashchange', sync)
    window.addEventListener('popstate', sync) // Back between /field#plans and /field fires no hashchange
    return () => {
      window.removeEventListener('hashchange', sync)
      window.removeEventListener('popstate', sync)
    }
  }, [pathname])

  const [today, jobs, plans] = phoneTabs(app, pathname, view, hash)
  const actions = quickActions(app, pathname, readOnly, open.data?.job_id)?.map((a) => ({ ...a, href: keepParams(a.href, pathname, params?.toString() ?? '') }))
  const tab = (t: typeof today) => {
    const Icon = TAB_ICON[t.id as keyof typeof TAB_ICON]
    const badge = t.id === 'today' && todayBadge ? todayBadge : 0
    return (
      <Link
        href={t.href!}
        onClick={() => setHash(hashOf(t.href!))}
        aria-current={t.active ? 'page' : undefined}
        className={`flex h-[50px] flex-col items-center justify-center gap-0.5 px-1 text-[10.5px] font-semibold transition-colors ${
          t.active ? 'text-navy' : 'text-ink-muted hover:text-ink'
        }`}
      >
        <span className="relative">
          <Icon className={`size-6 ${t.active ? 'stroke-[2.25]' : ''}`} aria-hidden />
          {badge ? (
            <span className="absolute -top-1 -right-2.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--brand-red)] px-1 text-[10px] font-semibold text-white">
              {badge}
              <span className="sr-only"> need you</span>
            </span>
          ) : null}
        </span>
        <span className="truncate">{t.label}</span>
      </Link>
    )
  }

  return (
    <>
      <nav
        aria-label={label}
        className={`fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface/95 px-1.5 pt-1 pb-[env(safe-area-inset-bottom)] backdrop-blur ${className}`}
      >
        <div className="grid grid-cols-5 items-center">
          {tab(today)}
          {tab(jobs)}
          <div className="flex justify-center">
            {actions ? (
              <button
                type="button"
                aria-label="Quick actions"
                aria-haspopup="dialog"
                aria-expanded={quickOpen}
                onClick={() => setQuickOpen(true)}
                className="-mt-[22px] flex size-14 items-center justify-center rounded-full bg-[var(--brand-red)] text-white shadow-[0_8px_18px_-4px_rgba(228,0,43,.45)] ring-4 ring-page active:brightness-95"
              >
                <Plus className="size-[26px] stroke-[2.4]" aria-hidden />
              </button>
            ) : null}
          </div>
          {tab(plans)}
          {readOnly ? <div /> : <NotificationBell area={app} variant="tab" />}
        </div>
      </nav>
      {actions ? (
        <QuickActions open={quickOpen} onOpenChange={setQuickOpen} actions={actions} jobsHref={jobs.href!} />
      ) : null}
    </>
  )
}

// The red +: links into the dialogs and sections that already exist (no new dialogs).
export function QuickActions({
  open,
  onOpenChange,
  actions,
  jobsHref,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  actions: QuickAction[]
  jobsHref: string
}) {
  return (
    <TechSheet open={open} onOpenChange={onOpenChange} title="Quick actions">
      {actions.length === 0 ? (
        <div className="flex flex-col gap-3">
          <p className="text-ink2">Open a job first. Problems, material and pins belong to a job.</p>
          <Link
            href={jobsHref}
            onClick={() => onOpenChange(false)}
            className="flex min-h-[52px] items-center justify-center rounded-xl bg-navy text-base font-semibold text-white"
          >
            Go to Jobs
          </Link>
        </div>
      ) : (
        <ul className="flex flex-col gap-2">
          {actions.map((a) => {
            const Icon = ACTION_ICON[a.id]
            return (
              <li key={a.id}>
                <Link
                  href={a.href}
                  scroll={!a.href.includes('?')} // a sheet or segment keeps the page's place, like useSheetParam
                  onClick={() => onOpenChange(false)}
                  className="flex min-h-[52px] items-center gap-3 rounded-xl bg-sunken px-4 text-base font-semibold text-ink active:bg-line"
                >
                  <Icon className={`size-5 shrink-0 ${a.id === 'problem' ? 'text-status-block' : 'text-navy'}`} aria-hidden />
                  {a.label}
                </Link>
              </li>
            )
          })}
        </ul>
      )}
    </TechSheet>
  )
}
