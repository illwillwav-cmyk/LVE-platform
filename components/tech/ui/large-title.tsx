import { ChevronLeft } from 'lucide-react'
import Link from 'next/link'
import { cn } from 'cn'
import { PHOENIX } from '@/lib/az-clock'

// "Friday, Dec 5" in Arizona time, for the home screens' eyebrow.
export const todayEyebrow = () => new Date().toLocaleDateString('en-US', { timeZone: PHOENIX, weekday: 'long', month: 'short', day: 'numeric' })

// A Studio section label ("MY TASKS"): 16 px uppercase by CSS only, so the heading's own text (and its accessible name) stays as written.
export const SECTION_LABEL = 'text-base font-semibold uppercase tracking-[.04em] text-ink-muted'

// Crew-safe: no money import. The Studio phone page header: back link, eyebrow and a 30 px title (2xl from md).
export function LargeTitle({
  title,
  eyebrow,
  back,
  actions,
  className,
}: {
  title: React.ReactNode
  eyebrow?: React.ReactNode
  back?: { href: string; label: string; className?: string }
  actions?: React.ReactNode
  className?: string
}) {
  return (
    <header className={cn('flex flex-col gap-0.5', className)}>
      {back ? (
        <Link
          href={back.href}
          className={cn('-ml-2 inline-flex min-h-11 w-fit items-center gap-0.5 rounded-md px-2 text-[17px] text-navy hover:bg-sunken', back.className)}
        >
          <ChevronLeft className="size-[22px] stroke-[2.4]" aria-hidden />
          {back.label}
        </Link>
      ) : null}
      <div className="flex flex-wrap items-end justify-between gap-x-3 gap-y-2">
        <div className="min-w-0">
          {eyebrow ? (
            <p className="text-base font-semibold tracking-[.04em] text-ink-muted uppercase" suppressHydrationWarning>
              {eyebrow}
            </p>
          ) : null}
          <h1 className="text-[30px] leading-[1.12] font-bold tracking-[-.025em] break-words text-ink md:text-2xl">{title}</h1>
        </div>
        {actions}
      </div>
    </header>
  )
}
