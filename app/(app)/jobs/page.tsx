'use client'

import { useQuery } from '@tanstack/react-query'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { use, useState } from 'react'
import { LoadError } from '@/components/load-error'
import { NewJobButton } from '@/components/job/new-job-dialog'
import { PlaceFilterSelect } from '@/components/place-filter'
import { useShowMore } from '@/components/show-more'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { jobLabel } from '@/lib/job-common'
import { JOB_STATUSES, jobsQuery, type JobStatus } from '@/lib/jobs'
import { matchesPlace, parsePlaceFilter, placeFilterParams, type PlaceFilter } from '@/lib/place-filter'
import { fetchOpenRoadblockCount, openRoadblockCountKey } from '@/lib/roadblocks'
import { matchesAll } from '@/lib/search'
import { createClient } from '@/lib/supabase/client'

export default function JobsPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const query = use(searchParams)
  const router = useRouter()
  const place = parsePlaceFilter(new URLSearchParams(query))
  // Rewrites ?customer=&site= and keeps every other key.
  const setPlace = (f: PlaceFilter) => {
    const rest = new URLSearchParams(query)
    rest.delete('customer')
    rest.delete('site')
    const qs = [rest.toString(), placeFilterParams(f)].filter(Boolean).join('&')
    router.replace(qs ? `/jobs?${qs}` : '/jobs', { scroll: false })
  }
  const load = useQuery(jobsQuery)
  const [status, setStatus] = useState<JobStatus | 'all'>('active')
  const [q, setQ] = useState('')
  // Open problems from the field, and material nobody has delivered or declined yet.
  const { data: open } = useQuery({ queryKey: openRoadblockCountKey, queryFn: () => fetchOpenRoadblockCount(createClient()), refetchInterval: 15_000 })
  const rows = load.data?.filter((j) => (status === 'all' || j.status === status) && matchesPlace(j, place)
    && matchesAll([jobLabel(j.job_number, j.phase_no), String(j.job_number), j.title, j.customer_name], q))
  const { shown, more } = useShowMore(rows ?? [], `${q}\0${status}\0${placeFilterParams(place)}`)

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-xl font-semibold">Jobs</h1>
        <NewJobButton customerId={place.customerId} propertyId={place.siteId} />
        <Button variant="outline" size="sm" nativeButton={false} render={<Link href="/time" />}>Time</Button>
        <Button variant="outline" size="sm" nativeButton={false} render={<Link href="/roadblocks" />}>
          Roadblocks
          {!!open && <Badge aria-label={`${open} open`}>{open}</Badge>}
        </Button>
      </div>
      <Tabs value={status} onValueChange={(v) => setStatus(v as typeof status)}>
        <TabsList>
          {JOB_STATUSES.map((s) => <TabsTrigger key={s.id} value={s.id}>{s.label}</TabsTrigger>)}
          <TabsTrigger value="all">All</TabsTrigger>
        </TabsList>
      </Tabs>
      <div className="flex flex-wrap items-center gap-2"><PlaceFilterSelect value={place} onChange={setPlace} /><Input type="search" aria-label="Search jobs" placeholder="Search…" className="h-9 w-full sm:w-64" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      {load.isError && <LoadError what="the jobs" onRetry={() => load.refetch()} />}
      {rows && (load.data!.length === 0 ? (
        <p className="text-sm text-muted-foreground">No jobs yet. A job is created when an estimate is accepted, or with New job.</p>
      ) : (
        // One table. From tablet width up it is a table (scrolling inside its own box if it must); on a phone each
        // row is drawn as a card, by CSS alone, the same way as the estimates pipeline.
        <div className="sm:overflow-x-auto">
          <table className="w-full text-sm max-sm:block sm:[&_td]:px-1.5 sm:[&_th]:px-1.5">
            <thead className="max-sm:hidden">
              <tr className="border-b text-left whitespace-nowrap text-muted-foreground">
                <th className="py-1">Job</th><th>Title</th><th>Customer</th><th>PM</th><th>Status</th>
                <th className="text-right">Open tasks</th><th>Created</th>
              </tr>
            </thead>
            <tbody className="max-sm:flex max-sm:flex-col max-sm:gap-2">
              {shown.map((j) => (
                <tr key={j.id} className="border-b max-sm:grid max-sm:grid-cols-2 max-sm:items-center max-sm:gap-x-3 max-sm:gap-y-1 max-sm:rounded-md max-sm:border max-sm:p-3">
                  <td className="py-1 font-mono"><Link className="underline max-sm:inline-block max-sm:py-2" href={`/jobs/${j.id}`}>{jobLabel(j.job_number, j.phase_no)}</Link></td>
                  <td className="break-words max-sm:order-1 max-sm:col-span-2 max-sm:font-medium">{j.title}{j.kind === 'service' && <Badge variant="outline" className="ml-2">Service</Badge>}</td>
                  <td className="break-words max-sm:order-2 max-sm:col-span-2"><Link className="underline" href={`/customers/${j.customer_id}`}>{j.customer_name}</Link></td>
                  <td className="max-sm:order-3 max-sm:text-muted-foreground max-sm:before:content-['PM_'] max-sm:empty:hidden">{j.pm?.full_name}</td>
                  <td className="capitalize max-sm:text-right">{j.status}</td>
                  <td className="text-right tabular-nums max-sm:order-4 max-sm:text-left max-sm:after:content-['_open_tasks']">{j.openTasks}</td>
                  <td className="tabular-nums max-sm:order-5 max-sm:col-span-2 max-sm:text-muted-foreground max-sm:before:content-['Created_']">{new Date(j.created_at).toLocaleDateString('en-US')}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {rows.length === 0 && <p className="py-2 text-sm text-muted-foreground">No jobs match.</p>}
        </div>
      ))}
      {more}
    </div>
  )
}
