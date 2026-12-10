'use client'

import { meQuery as meIdQuery, useNow } from '@/components/tech/check-in-card'
import { MyActionItems } from '@/components/action-items/my-action-items'
import { MyWalks } from '@/components/walk/my-walks'

import { useQuery } from '@tanstack/react-query'
import { CalendarDays, Plus } from 'lucide-react'
import Link from 'next/link'
import { Dashboard } from '@/components/home/dashboard'
import { CONTROL } from '@/components/home/widgets/placeholder-rows'
import { buttonVariants } from '@/components/ui/button'
import { StudioPage } from '@/components/ui/studio-page'
import { createClient } from '@/lib/supabase/client'

function greeting(now: Date): string {
  const hour = Number(
    new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Phoenix',
      hour: 'numeric',
      hour12: false,
    }).format(now),
  )
  if (hour < 12) return 'Good morning'
  if (hour < 17) return 'Good afternoon'
  return 'Good evening'
}

// "Friday, December 5 · 9:41 AM · Phoenix"
const DAY = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Phoenix', weekday: 'long', month: 'long', day: 'numeric' })
const TIME = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Phoenix', hour: 'numeric', minute: '2-digit' })

// Office only (the office layout sends supervisors and techs to their own home screens).
export function OfficeHome() {
  const now = useNow()

  const meQuery = useQuery({
    queryKey: ['home', 'office', 'me'],
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const db = createClient()
      const uid = (await db.auth.getClaims()).data?.claims.sub
      if (!uid) return ''
      const { data } = await db.from('profiles').select('full_name').eq('id', uid).maybeSingle()
      return data?.full_name?.trim().split(/\s+/)[0] ?? ''
    },
  })
  const firstName = meQuery.data
  const { data: me } = useQuery(meIdQuery)

  return (
    <StudioPage>
      <Dashboard
        eyebrow={<span suppressHydrationWarning>{DAY.format(now)} · {TIME.format(now)} · Phoenix</span>}
        title={`${greeting(now)}${firstName ? `, ${firstName}` : ''}`}
        actions={
          <>
            <Link href="/schedule" className={buttonVariants({ variant: 'outline', className: CONTROL })}>
              <CalendarDays aria-hidden />Schedule
            </Link>
            <Link href="/estimates?new=1" className={buttonVariants({ className: CONTROL })}>
              <Plus aria-hidden />New estimate
            </Link>
          </>
        }
      />
      <MyActionItems userId={me} withTeam reportBase="/meetings" className="mt-5" />
      <MyWalks userId={me} basePath="/walks" className="mt-5" />
    </StudioPage>
  )
}
