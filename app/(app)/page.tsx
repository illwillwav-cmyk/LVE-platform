'use client'

import { useNow } from '@/components/tech/check-in-card'

import { useQuery } from '@tanstack/react-query'
import Link from 'next/link'
import { Dashboard } from '@/components/home/dashboard'
import { buttonVariants } from '@/components/ui/button'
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

// Office only (the office layout sends supervisors and techs to their own home screens).
export default function OfficeHomePage() {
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

  return (
    <Dashboard>
      <h1 className="text-xl font-semibold">
        {greeting(now)}
        {firstName ? `, ${firstName}` : ''}
      </h1>
      <Link href="/estimates?new=1" className={buttonVariants({ size: 'default' })}>
        New estimate
      </Link>
    </Dashboard>
  )
}
