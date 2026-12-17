'use client'

import { DeleteRecordButton } from '@/components/trash/delete-record-button'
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
import { Button } from '@/components/ui/button'
import { StatusChip } from '@/components/ui/status-chip'
import { CARD_BODY, CELL_SUB, EmptyState, PageHead, StudioCard, StudioPage, TBL, TBL_CELL, TBL_HEAD } from '@/components/ui/studio-page'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { EditSiteDialog } from '@/components/customer/local-forms'
import { NewJobButton } from '@/components/job/new-job-dialog'
import { NewServiceCallButton } from '@/components/service/service-call-dialog'
import { CUSTOMER_GONE, customerLabel, fetchSite, isLocal, SITE_GONE, siteAddress, siteKey, siteTimeline } from '@/lib/customers'
import { fetchSiteJobberJobs, formatHours, jobHoursByJob, siteJobberHoursKey, siteJobberJobsKey } from '@/lib/jobber-jobs'
import { formatCents } from '@/lib/money'
import type { PinTone } from '@/lib/plans'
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
    const gone = load.error?.message === SITE_GONE || load.error?.message === CUSTOMER_GONE
    return (
      <StudioPage>
        <PageHead eyebrow="Site" title={gone ? 'Site not found' : 'Site'} />
        {gone ? <p className="text-sm text-ink-muted max-sm:text-base">{load.error!.message}.</p>
          : load.isError ? <LoadError what="the site" onRetry={() => load.refetch()} /> : <p className="text-sm text-ink-muted max-sm:text-base">Loading…</p>}
      </StudioPage>
    )
  }
  const { site, customer, estimates, jobs } = load.data
  const timeline = siteTimeline(estimates, jobs, jobberJobs.data ?? [], jobberHours.data)
  const chip = 'normal-case tracking-normal'

  return (
    <StudioPage>
      <PageHead
        eyebrow={<>
          Site
          <Link className="inline-flex items-center normal-case tracking-normal break-words text-ink2 underline max-lg:min-h-11 pointer-coarse:min-h-11" href={`/customers/${customer.id}`}>{customerLabel(customer)}</Link>
          {isLocal(site) && <StatusChip tone="navy" className={chip}>Added here</StatusChip>}
          {site.is_archived && <StatusChip tone="todo" className={chip}>Archived</StatusChip>}
          {site.name && <span className="normal-case tracking-normal">{site.name}</span>}
        </>}
        title={siteAddress(site) || 'No address'}
        actions={<>
          <Button size="sm" nativeButton={false}
            render={<Link href={`/estimates?${new URLSearchParams({ new: '1', customer: customer.id, site: site.id })}`} />}>
            New estimate at this site
          </Button>
          <NewJobButton customerId={customer.id} propertyId={site.id} />
          <NewServiceCallButton area="office" customerId={customer.id} propertyId={site.id} className="h-8 text-sm" />
          {isLocal(site) && <EditSiteDialog site={site} />}
          <DeleteRecordButton kind="site" id={site.id} name={siteAddress(site) || 'this site'} inJobber={!isLocal(site)} backTo={`/customers/${customer.id}`} />
        </>}
        meta={<SiteJobberDetails site={site} />}
      />
      <SiteSearch propertyId={site.id} customerId={customer.id} />
      {/* The bar scrolls sideways inside itself on a phone; the page never does. */}
      <div className="overflow-x-auto">
        <Tabs value={tab} onValueChange={(v) => router.replace(`/sites/${id}?tab=${v}`, { scroll: false })}>
          <TabsList>
            {TABS.map((t) => <TabsTrigger key={t} value={t.toLowerCase()}>{t}</TabsTrigger>)}
          </TabsList>
        </Tabs>
      </div>

      {tab === 'history' && (
        <StudioCard title="History" count={timeline.length}>
          {timeline.length === 0 ? <EmptyState>Nothing has been estimated or done at this site yet.</EmptyState> : (
            <div className="overflow-x-auto">
              <table className={TBL}>
                <thead className="max-sm:hidden">
                  <tr>
                    <th className={TBL_HEAD}>Number · Title</th><th className={TBL_HEAD}>Status</th><th className={`${TBL_HEAD} text-right`}>Hours</th>
                    <th className={`${TBL_HEAD} text-right`}>Value</th><th className={`${TBL_HEAD} text-right`}>Date</th>
                  </tr>
                </thead>
                <tbody>
                  {timeline.map((e) => {
                    const hours = <>{e.minutes === null ? '—' : formatHours(e.minutes)}{e.hoursPartial && <span title="Jobber has more time entries than were imported"> +</span>}</>
                    const value = e.valueCents === null ? 'No estimate' : formatCents(e.valueCents)
                    const date = e.date ? new Date(e.date).toLocaleDateString('en-US') : '—'
                    return (
                      <tr key={e.id}>
                        <td className={`${TBL_CELL} break-words`}>
                          <Link className="font-mono text-xs font-semibold underline max-sm:inline-block max-sm:py-2 max-sm:text-base" href={e.href}>{e.label}</Link>
                          <span className="block font-medium text-ink">{e.title}</span>
                          {/* On a phone the other columns fold into this line. */}
                          <span className={`${CELL_SUB} capitalize sm:hidden`}>{e.status} · {hours} · {value} · {date}</span>
                        </td>
                        <td className={`${TBL_CELL} whitespace-nowrap max-sm:hidden`}><StatusChip tone={historyTone(e.status)} className="capitalize">{e.status}</StatusChip></td>
                        <td className={`${TBL_CELL} text-right whitespace-nowrap tabular-nums max-sm:hidden`}>{hours}</td>
                        <td className={`${TBL_CELL} text-right font-semibold whitespace-nowrap tabular-nums max-sm:hidden`}>{value}</td>
                        <td className={`${TBL_CELL} text-right whitespace-nowrap text-ink-muted tabular-nums max-sm:hidden`}>{date}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </StudioCard>
      )}
      {tab === 'jobber' && <StudioCard title="Jobber"><JobberHistory by={{ propertyId: site.id }} /></StudioCard>}
      {tab === 'notes' && <StudioCard as="div" title="Notes"><div className={CARD_BODY}><SiteNotes propertyId={site.id} canEdit customerId={customer.id} /></div></StudioCard>}
      {tab === 'files' && <SiteFiles propertyId={site.id} canEdit customerId={customer.id} />}
      {/* A div card: the logins component is itself the "Logins" region. */}
      {tab === 'logins' && <StudioCard as="div" title="Logins"><div className={CARD_BODY}><SiteLogins key={query.device ?? ''} propertyId={site.id} deviceId={query.device ?? null} canDelete /></div></StudioCard>}
      {tab === 'devices' && <SiteDevices propertyId={site.id} customerId={customer.id} jobs={jobs} jobFilter={query.job ?? null} deviceId={query.device ?? null} />}
    </StudioPage>
  )
}

// The history's status word, as a chip colour (no new data: the word it already shows).
function historyTone(status: string): PinTone {
  const s = status.toLowerCase()
  if (/(won|accepted|complete|done|closed|paid|invoiced)/.test(s)) return 'done'
  if (/(lost|declined|cancel|archived)/.test(s)) return 'todo'
  if (/(progress|active|scheduled|upcoming)/.test(s)) return 'prog'
  if (/(sent|review|draft|pending)/.test(s)) return 'review'
  return 'navy'
}
