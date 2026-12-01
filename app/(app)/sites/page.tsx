'use client'

import { useQuery } from '@tanstack/react-query'
import Link from 'next/link'
import { useEffect, useState } from 'react'
import { LoadError } from '@/components/load-error'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { createClient } from '@/lib/supabase/client'

const jobNum = (matched: string) => {
  const m = /^job #(\d+)$/.exec(matched)
  return m ? Number(m[1]) : null
}

// Row opens the Jobber job page for a Jobber job #N on that same site (LVE and Jobber numbers overlap), Notes for a note match, History for an LVE job #N, else the site's first tab.
const rowHref = (r: { property_id: string; matched: string }, jobberBySiteNum: Map<string, string>) => {
  const n = jobNum(r.matched)
  const jobberId = n === null ? undefined : jobberBySiteNum.get(`${r.property_id}:${n}`)
  if (jobberId) return `/jobber-jobs/${jobberId}`
  return `/sites/${r.property_id}${r.matched === 'note' ? '?tab=notes' : r.matched.startsWith('job #') ? '?tab=history' : ''}`
}

export default function SitesPage() {
  const [text, setText] = useState('')
  const [q, setQ] = useState('')
  useEffect(() => {
    const t = setTimeout(() => setQ(text.trim()), 300)
    return () => clearTimeout(t)
  }, [text])
  const load = useQuery({
    queryKey: ['search-sites', q],
    enabled: q.length >= 2,
    queryFn: async () => {
      const db = createClient()
      const { data, error } = await db.rpc('search_sites', { q })
      if (error) throw error
      const nums = [...new Set(data.map((r) => jobNum(r.matched)).filter((n): n is number => n !== null))]
      const jobberBySiteNum = new Map<string, string>()
      if (nums.length > 0) {
        const jj = await db.from('jobber_jobs').select('id, job_number, property_id').in('job_number', nums)
        if (!jj.error) jj.data.forEach((row) => jobberBySiteNum.set(`${row.property_id}:${row.job_number}`, row.id))
      }
      return { rows: data, jobberBySiteNum }
    },
  })

  return (
    <div className="flex flex-col gap-3">
      <h1 className="text-xl font-semibold">Sites</h1>
      <Input type="search" aria-label="Search sites" placeholder="Job number, address, customer, or a note…"
        className="h-9 w-full sm:w-96" value={text} onChange={(e) => setText(e.target.value)} />
      {load.isError && <LoadError what="the sites" onRetry={() => load.refetch()} />}
      {q.length < 2 && <p className="text-sm text-muted-foreground">Type at least two characters.</p>}
      {load.data && (load.data.rows.length === 0 ? <p className="text-sm text-muted-foreground">No site matches.</p> : (
        <ul className="flex flex-col divide-y rounded-md border">
          {load.data.rows.map((r) => (
            <li key={r.property_id}>
              <Link href={rowHref(r, load.data.jobberBySiteNum)} className="flex flex-col gap-0.5 px-3 py-2 hover:bg-muted">
                <span className="flex flex-wrap items-center gap-2 font-medium break-words">
                  {r.address || 'No address'}
                  {r.is_archived && <Badge variant="secondary">Archived</Badge>}
                </span>
                <span className="text-sm text-muted-foreground break-words">{r.customer_name}</span>
                <span className="text-sm break-words">
                  <span className="font-medium">{r.matched}</span>{r.snippet ? `: ${r.snippet}` : ''}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ))}
    </div>
  )
}
