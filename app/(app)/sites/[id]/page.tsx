'use client'

import { useQuery } from '@tanstack/react-query'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { use } from 'react'
import { LoadError } from '@/components/load-error'
import { JobberHistory, SiteJobberDetails } from '@/components/customer/jobber-details'
import { SiteDevices } from '@/components/site/site-devices'
import { SiteFiles } from '@/components/site/site-files'
import { SiteNotes } from '@/components/site/site-notes'
import { SiteSearch } from '@/components/site/site-search'
import { SiteLogins } from '@/components/vault/site-logins'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { EditSiteDialog } from '@/components/customer/local-forms'
import { NewJobButton } from '@/components/job/new-job-dialog'
import { NewServiceCallButton } from '@/components/service/service-call-dialog'
import { CUSTOMER_GONE, customerLabel, fetchSite, isLocal, SITE_GONE, siteAddress, siteKey, siteTimeline } from '@/lib/customers'
import { fetchSiteJobberJobs, formatHours, jobHoursByJob, siteJobberHoursKey, siteJobberJobsKey } from '@/lib/jobber-jobs'
import { formatCents } from '@/lib/money'
import { createClient } from '@/lib/supabase/client'

const TABS = ['History', 'Jobber', 'Notes', 'Files', 'Devices', 'Logins'] as const

export default function SitePage({ params, searchParams }: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ tab?: string; job?: string; device?: string }>
}) {
  const { id } = use(params)
  const query = use(searchParams)
  const tab = TABS.map((t) => t.toLowerCase()).includes(query.tab ?? '') ? query.tab! : 'history'
  const router = useRouter()
  const load = useQuery({
    queryKey: siteKey(id), queryFn: () => fetchSite(createClient(), id),
    retry: (count, error) => error.message !== SITE_GONE && error.message !== CUSTOMER_GONE && count < 3,
  })

  const jobberJobs = useQuery({ queryKey: siteJobberJobsKey(id), queryFn: () => fetchSiteJobberJobs(createClient(), id) })
  const jobberIds = (jobberJobs.data ?? []).map((j) => j.jobber_id)
  const jobberHours = useQuery({
    queryKey: [...siteJobberHoursKey(id), jobberIds.join(',')],
    enabled: jobberIds.length > 0,
    queryFn: () => jobHoursByJob(createClient(), jobberIds),
  })

  if (!load.data) {
    if (load.error?.message === SITE_GONE || load.error?.message === CUSTOMER_GONE) return <p className="text-sm text-muted-foreground">{load.error.message}.</p>
    return load.isError ? <LoadError what="the site" onRetry={() => load.refetch()} /> : <p className="text-sm text-muted-foreground">Loading…</p>
  }
  const { site, customer, estimates, jobs } = load.data
  const timeline = siteTimeline(estimates, jobs, jobberJobs.data ?? [], jobberHours.data)

  return (
    <div className="flex flex-col gap-3">
      <header className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="min-w-0 text-xl font-semibold break-words">{siteAddress(site) || 'No address'}</h1>
          {site.name && <span className="text-muted-foreground">{site.name}</span>}
          {isLocal(site) && <Badge variant="outline">Added here</Badge>}
          {site.is_archived && <Badge variant="secondary">Archived</Badge>}
          {isLocal(site) && <span className="ml-auto"><EditSiteDialog site={site} /></span>}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Link className="text-sm break-words underline" href={`/customers/${customer.id}`}>{customerLabel(customer)}</Link>
          <Button size="sm" className="ml-auto" nativeButton={false}
            render={<Link href={`/estimates?${new URLSearchParams({ new: '1', customer: customer.id, site: site.id })}`} />}>
            New estimate at this site
          </Button>
          <NewJobButton customerId={customer.id} propertyId={site.id} />
          <NewServiceCallButton area="office" customerId={customer.id} propertyId={site.id} className="h-8 text-sm" />
        </div>
        <SiteJobberDetails site={site} />
        <SiteSearch propertyId={site.id} customerId={customer.id} />
      </header>
      {/* The bar scrolls sideways inside itself on a phone; the page never does. */}
      <div className="overflow-x-auto">
        <Tabs value={tab} onValueChange={(v) => router.replace(`/sites/${id}?tab=${v}`, { scroll: false })}>
          <TabsList>
            {TABS.map((t) => <TabsTrigger key={t} value={t.toLowerCase()}>{t}</TabsTrigger>)}
          </TabsList>
        </Tabs>
      </div>

      {tab === 'history' && (timeline.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nothing has been estimated or done at this site yet.</p>
      ) : (
        <table className="w-full text-sm max-sm:block sm:[&_td]:px-1.5 sm:[&_th]:px-1.5">
          <thead className="max-sm:hidden">
            <tr className="border-b text-left text-muted-foreground">
              <th className="py-1">Number</th><th>Title</th><th>Status</th><th className="text-right">Hours</th><th className="text-right">Value</th><th className="text-right">Date</th>
            </tr>
          </thead>
          <tbody className="max-sm:flex max-sm:flex-col max-sm:gap-2">
            {timeline.map((e) => (
              <tr key={e.id} className="border-b max-sm:grid max-sm:grid-cols-2 max-sm:items-center max-sm:gap-x-3 max-sm:gap-y-1 max-sm:rounded-md max-sm:border max-sm:p-3">
                <td className="py-1 font-mono">
                  <Link className="underline max-sm:inline-block max-sm:py-2" href={e.href}>{e.label}</Link>
                </td>
                <td className="break-words max-sm:order-1 max-sm:col-span-2 max-sm:font-medium">{e.title}</td>
                <td className="capitalize max-sm:order-2">{e.status}</td>
                <td className="text-right tabular-nums max-sm:order-2 max-sm:text-left">{e.minutes === null ? '—' : formatHours(e.minutes)}{e.hoursPartial && <span title="Jobber has more time entries than were imported"> +</span>}</td>
                <td className="text-right tabular-nums max-sm:font-semibold">{e.valueCents === null ? 'No estimate' : formatCents(e.valueCents)}</td>
                <td className="text-right tabular-nums max-sm:order-2 max-sm:text-muted-foreground">{e.date ? new Date(e.date).toLocaleDateString('en-US') : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ))}
      {tab === 'jobber' && <JobberHistory by={{ propertyId: site.id }} />}
      {tab === 'notes' && <SiteNotes propertyId={site.id} canEdit customerId={customer.id} />}
      {tab === 'files' && <SiteFiles propertyId={site.id} canEdit customerId={customer.id} />}
      {tab === 'logins' && <SiteLogins key={query.device ?? ''} propertyId={site.id} deviceId={query.device ?? null} canDelete />}
      {tab === 'devices' && <SiteDevices propertyId={site.id} customerId={customer.id} jobs={jobs} jobFilter={query.job ?? null} deviceId={query.device ?? null} />}
    </div>
  )
}
