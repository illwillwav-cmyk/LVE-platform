'use client'

import { useQuery } from '@tanstack/react-query'
import Link from 'next/link'
import { useState } from 'react'
import { LoadError } from '@/components/load-error'
import { Input } from '@/components/ui/input'
import { fetchFieldHome, fieldHomeKey } from '@/lib/field'
import { jobLabel } from '@/lib/job-common'
import { matchesAll } from '@/lib/search'
import { createClient } from '@/lib/supabase/client'

// The supervisor's active jobs (the same read as the field home).
export default function FieldJobsPage() {
  const load = useQuery({ queryKey: fieldHomeKey, queryFn: () => fetchFieldHome(createClient()), refetchInterval: 15_000 })
  const [q, setQ] = useState('')
  const jobs = load.data?.jobs.filter((j) => matchesAll([jobLabel(j.job_number, j.phase_no), j.title, j.customer_name], q))
  return (
    <div className="flex flex-col gap-3 text-base">
      <h1 className="text-xl font-semibold">Jobs</h1>
      <Input type="search" aria-label="Search jobs" placeholder="Search…" className="h-11 text-base" value={q} onChange={(e) => setQ(e.target.value)} />
      {load.isError ? <LoadError phone what="the jobs" onRetry={() => load.refetch()} />
        : !jobs ? <p className="text-muted-foreground">Loading…</p>
        : jobs.length === 0 ? <p className="text-muted-foreground">No active jobs.</p>
        : (
          <ul className="flex flex-col gap-2">
            {jobs.map((j) => (
              <li key={j.id}>
                <Link href={`/field/jobs/${j.id}`} className="flex min-h-11 flex-col rounded-lg border p-3">
                  <span><span className="font-mono text-muted-foreground">{jobLabel(j.job_number, j.phase_no)}</span> {j.title}</span>
                  {j.customer_name && <span className="text-muted-foreground">{j.customer_name}</span>}
                </Link>
              </li>
            ))}
          </ul>
        )}
    </div>
  )
}
