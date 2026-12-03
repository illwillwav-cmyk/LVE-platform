'use client'

import { useQuery } from '@tanstack/react-query'
import { AlertTriangle, ArrowLeft, Boxes, ClipboardCheck, FileText, PackagePlus, Phone } from 'lucide-react'
import Link from 'next/link'
import { toast } from 'sonner'
import { usePathname, useRouter } from 'next/navigation'
import { use, useEffect, useState } from 'react'
import { CrewCloseout } from '@/components/closeout/crew-closeout'
import { LogEntry } from '@/components/job/field-log'
import { MaterialsList } from '@/components/job/materials-list'
import { LoadError } from '@/components/load-error'
import { SiteFiles } from '@/components/site/site-files'
import { SiteNotes } from '@/components/site/site-notes'
import { SiteSearch } from '@/components/site/site-search'
import { BeforeYouGo, DirectionsButton } from '@/components/tech/before-you-go'
import { CheckInButton, CheckInCard, meQuery, useMyOpenEntry, useNow } from '@/components/tech/check-in-card'
import { CheckoutFlow } from '@/components/tech/checkout/checkout-flow'
import { DailyReportForm } from '@/components/tech/daily-report-form'
import { CallDevice } from '@/components/tech/devices/call-device'
import { JobDevices } from '@/components/tech/devices/job-devices'
import { MaterialPickupCard } from '@/components/tech/material-pickup-card'
import { MaterialRequestForm } from '@/components/tech/material-request-form'
import { MyRequests } from '@/components/tech/my-requests'
import { MyTaskCard } from '@/components/tech/my-task-card'
import { NoteForm } from '@/components/tech/note-form'
import { PartsUsed } from '@/components/tech/parts-used'
import { PrintsSheet } from '@/components/tech/prints-sheet'
import { RoadblockForm } from '@/components/tech/roadblock-form'
import { RoadblockList } from '@/components/tech/roadblock-list'
import { ScopeOfWork } from '@/components/tech/scope-of-work'
import { SiteOtherJobs } from '@/components/tech/site-other-jobs'
import { TodayLists } from '@/components/tech/today-list'
import { SiteLogins } from '@/components/vault/site-logins'
import { ActionBar } from '@/components/tech/ui/action-bar'
import { AppShell } from '@/components/tech/ui/app-shell'
import { TechCard } from '@/components/tech/ui/card'
import { TechSheet, useSheetParam } from '@/components/tech/ui/sheet'
import { Button } from '@/components/ui/button'
import { fieldLogQuery } from '@/lib/field-log'
import { jobLabel } from '@/lib/job-common'
import { fetchJobRoadblocks, jobRoadblocksKey } from '@/lib/roadblocks'
import { fetchMySchedules, mySchedulesKey } from '@/lib/schedule'
import { createClient } from '@/lib/supabase/client'
import { fetchMyJob, fetchMyJobs, localToday, myJobKey, myJobsKey } from '@/lib/tech'
import { elapsedLabel, fetchMyTime, myTimeKey } from '@/lib/time'
import { phoneFrom, todayCards } from '@/lib/today'

const TABS = [
  { id: 'tasks', label: 'Tasks' },
  { id: 'devices', label: 'Devices' },
  { id: 'info', label: 'Info' },
  { id: 'files', label: 'Files' },
  { id: 'site', label: 'Site' },
] as const
type Tab = (typeof TABS)[number]['id']

function Section({ title, id, children }: { title: string; id?: string; children?: React.ReactNode }) {
  return (
    <section id={id} className="flex flex-col gap-2.5 text-base">
      <h2 className="text-lg font-semibold">{title}</h2>
      {children}
    </section>
  )
}

export default function MyJobPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ view?: string; sheet?: string; device?: string }>
}) {
  const { id } = use(params)
  const sp = use(searchParams)
  const router = useRouter()
  const pathname = usePathname()
  const { current: activeSheet, openSheet, closeSheet } = useSheetParam()

  const tab: Tab = TABS.some((v) => v.id === sp.view) ? (sp.view as Tab) : 'tasks'
  const showTab = (next: Tab) => {
    router.replace(next === 'tasks' ? pathname : `${pathname}?view=${next}`, { scroll: false })
  }

  // Map legacy notification hashes and query params (?view=report|end, #roadblocks, #daily-report) to sheets.
  useEffect(() => {
    const hash = window.location.hash
    if (hash === '#roadblocks' || sp.view === 'report') {
      router.replace(`${pathname}?sheet=problem`, { scroll: false })
    } else if (hash === '#daily-report' || sp.view === 'end') {
      router.replace(`${pathname}?sheet=checkout`, { scroll: false })
    }
  }, [pathname, router, sp.view])

  const [today] = useState(localToday)
  const now = useNow()
  const load = useQuery({ queryKey: myJobKey(id), queryFn: () => fetchMyJob(createClient(), id), refetchInterval: 5 * 60_000 })
  // One wave with the job: row-level security gives these nothing for a job the tech can't see, and `load` shows that.
  const log = useQuery(fieldLogQuery(id))
  const { data: me } = useQuery(meQuery)
  const open = useMyOpenEntry(me || undefined)
  const time = useQuery({ queryKey: myTimeKey(id), queryFn: () => fetchMyTime(createClient(), id, me!), enabled: !!me })
  const roadblocks = useQuery({ queryKey: jobRoadblocksKey(id), queryFn: () => fetchJobRoadblocks(createClient(), id), refetchInterval: 15_000 })

  // Desktop left-column Today list data (already cached from /my).
  const allJobs = useQuery({ queryKey: myJobsKey, queryFn: () => fetchMyJobs(createClient()), staleTime: 30_000 })
  const mySchedule = useQuery({ queryKey: mySchedulesKey, queryFn: () => fetchMySchedules(createClient(), me!), enabled: !!me, staleTime: 60_000 })
  const otherJobsCount = useQuery({
    queryKey: ['site-other-jobs-count', id],
    queryFn: async () => {
      const { data, error } = await createClient().rpc('site_other_jobs', { p_job_id: id })
      if (error) throw error
      return data.length
    },
    enabled: Boolean(load.data?.job.property_id),
    staleTime: 5 * 60_000,
  })

  if (load.data === undefined) {
    return load.isError ? <LoadError phone what="the job" onRetry={() => load.refetch()} /> : <p className="text-base text-muted-foreground">Loading…</p>
  }
  if (load.data === null) {
    return (
      <div className="flex flex-col gap-2 text-base">
        <p>This job is not assigned to you.</p>
        <Link href="/my" className="flex h-11 items-center self-start underline">Back to Today</Link>
      </div>
    )
  }

  const { job, tasks, materials, files, taskPhotos, taskGuides, taskLineItems } = load.data
  const ORDER: Record<string, number> = { in_progress: 0, scheduled: 1, todo: 1, blocked: 2, review: 3, done: 4 }
  const sorted = [...tasks].sort((a, b) => (ORDER[a.status] ?? 1) - (ORDER[b.status] ?? 1))
  const activeTasks = sorted.filter((t) => t.status !== 'review' && t.status !== 'done')
  const finishedTasks = sorted.filter((t) => t.status === 'review' || t.status === 'done')
  const checkedInHere = open.data?.job_id === job.id
  const checkedInElsewhere = Boolean(open.data && open.data.job_id !== job.id)
  const contactPhone = job.site_contact ? phoneFrom(job.site_contact) : null
  const openProblems = (roadblocks.data ?? []).filter((r) => r.status === 'open').length

  const leftGrouped = allJobs.data
    ? todayCards(mySchedule.data ?? [], allJobs.data, open.data?.job_id ?? null, now)
    : null

  const leftColumn = leftGrouped ? (
    <div className="flex flex-col gap-3">
      <p className="text-lg font-semibold">Today</p>
      <TodayLists
        nowCard={leftGrouped.now}
        later={leftGrouped.later}
        tomorrow={leftGrouped.tomorrow}
        otherJobs={leftGrouped.otherJobs}
        me={me}
        openEntry={open.data}
        now={now}
        activeJobId={id}
        compact
      />
    </div>
  ) : null

  const rightColumn = (
    <div className="flex flex-col gap-3 text-base">
      <TechCard className="flex flex-col gap-2">
        <h2 className="text-base font-semibold">Prints</h2>
        <p className="text-muted-foreground">
          {files.length === 0 ? 'No prints on this job yet.' : `${files.length} job ${files.length === 1 ? 'print' : 'prints'}`}
        </p>
        <Button variant="outline" className="h-11 w-full justify-start gap-2 text-base" onClick={() => openSheet('prints')}>
          <FileText className="size-4" aria-hidden />
          Open prints
        </Button>
      </TechCard>

      {job.property_id ? (
        <TechCard className="flex flex-col gap-2">
          <h2 className="text-base font-semibold">
            Notes from other jobs{otherJobsCount.data !== undefined ? ` (${otherJobsCount.data})` : ''}
          </h2>
          <Button variant="outline" className="h-11 w-full text-base" onClick={() => showTab('site')}>
            Open site history
          </Button>
        </TechCard>
      ) : null}

      {job.site_contact ? (
        <TechCard className="flex flex-col gap-2">
          <h2 className="text-base font-semibold">Site contact</h2>
          <p className="break-words text-muted-foreground">{job.site_contact}</p>
          {contactPhone ? (
            <Button variant="outline" className="h-11 w-full gap-2 text-base" render={<a href={`tel:${contactPhone}`} />}>
              <Phone className="size-4" aria-hidden />
              Call
            </Button>
          ) : null}
        </TechCard>
      ) : null}

      <TechCard className="flex flex-col gap-2">
        <h2 className="text-base font-semibold">Need help?</h2>
        <Button variant="outline" className="h-11 w-full justify-start gap-2 text-base" onClick={() => openSheet('problem')}>
          <AlertTriangle className="size-4" aria-hidden />
          Report a problem{openProblems > 0 ? ` (${openProblems})` : ''}
        </Button>
        <Button variant="outline" className="h-11 w-full justify-start gap-2 text-base" onClick={() => openSheet('material')}>
          <PackagePlus className="size-4" aria-hidden />
          Need material
        </Button>
      </TechCard>
    </div>
  )

  const primaryAction =
    me && open.data === null ? (
      <CheckInButton jobId={job.id} userId={me} />
    ) : checkedInHere ? (
      <Button type="button" className="h-12 w-full text-base" onClick={() => openSheet('checkout')}>
        End my day
      </Button>
    ) : checkedInElsewhere ? (
      <Button type="button" className="h-12 w-full text-base" onClick={() => openSheet('switch')}>
        Check out there and check in here
      </Button>
    ) : (
      <Button type="button" className="h-12 w-full text-base" disabled>
        Loading…
      </Button>
    )

  return (
    <AppShell left={leftColumn} right={rightColumn}>
      <div className="flex flex-col gap-4 pb-64 text-base lg:pb-4 [&_button]:scroll-mb-60 [&_a]:scroll-mb-60">
        {load.isError ? <LoadError phone saved what="the job" onRetry={() => load.refetch()} /> : null}
        <TechCard className="flex flex-col gap-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Link
              href="/my"
              className="inline-flex h-11 items-center gap-1.5 rounded-md px-1 font-medium text-primary hover:bg-muted lg:hidden"
            >
              <ArrowLeft className="size-5" aria-hidden />
              <span>Today</span>
            </Link>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-muted-foreground">{jobLabel(job.job_number, job.phase_no)}</span>
              {checkedInHere && open.data ? (
                <span className="rounded-full bg-primary/10 px-2.5 py-0.5 font-medium text-primary">
                  On site {elapsedLabel(open.data.started_at, now)}
                </span>
              ) : null}
            </div>
            <div className="flex items-center gap-2">
              <Button variant="outline" className="h-11 gap-1.5 px-3 text-base" onClick={() => openSheet('prints')}>
                <FileText className="size-4" aria-hidden />
                Prints
              </Button>
              {job.site_address ? <DirectionsButton address={job.site_address} /> : null}
            </div>
          </div>

          <h1 className="text-xl font-semibold break-words">{job.title}</h1>
          <p className="break-words text-muted-foreground">{job.customer_name}</p>
          {job.site_address ? <p className="break-words text-muted-foreground">{job.site_address}</p> : null}
        </TechCard>

        <nav
          aria-label="This job"
          className="sticky top-14 z-20 -mx-3 border-b bg-background/95 px-3 backdrop-blur sm:-mx-4 sm:px-4 lg:static lg:mx-0 lg:rounded-xl lg:border lg:bg-card lg:px-2"
        >
          {/* five tabs: at 375 px the bar scrolls inside itself, never the page */}
          <div className="flex overflow-x-auto">
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => showTab(t.id)}
                aria-current={tab === t.id ? 'page' : undefined}
                className="flex h-12 min-w-[4.5rem] flex-1 shrink-0 items-center justify-center border-b-2 border-transparent px-2 text-base font-medium text-muted-foreground aria-[current=page]:border-[var(--brand-red)] aria-[current=page]:text-primary"
              >
                {t.label}
              </button>
            ))}
          </div>
        </nav>

        {tab === 'tasks' ? (
          <div className="flex flex-col gap-4">
            <BeforeYouGo job={job} userId={me} onSite={checkedInHere} onAllNotes={() => showTab('site')} />
            <MaterialPickupCard jobId={id} />

            <Section title="My tasks">
              {tasks.length === 0 ? (
                <TechCard>
                  <p className="text-muted-foreground">No tasks are assigned to you on this job.</p>
                </TechCard>
              ) : (
                <>
                  {activeTasks.length > 0 ? (
                    <ul className="flex flex-col gap-3">
                      {me &&
                        activeTasks.map((t) => (
                          <MyTaskCard
                            key={t.id}
                            task={t}
                            today={today}
                            userId={me}
                            photos={taskPhotos.filter((p) => p.task_id === t.id)}
                            guides={taskGuides[t.id] ?? []}
                            lineItems={taskLineItems?.[t.id] ?? []}
                            roadblocks={(roadblocks.data ?? []).filter((r) => r.task_id === t.id && r.status === 'open')}
                          />
                        ))}
                    </ul>
                  ) : null}

                  {finishedTasks.length > 0 ? (
                    <details open={activeTasks.length === 0} className="rounded-xl border bg-card">
                      <summary className="flex h-12 cursor-pointer list-none items-center justify-between px-4 font-semibold">
                        <span>Ready for review &amp; done ({finishedTasks.length})</span>
                        <span aria-hidden className="text-muted-foreground">›</span>
                      </summary>
                      <ul className="flex flex-col gap-3 px-3 pb-3">
                        {me &&
                          finishedTasks.map((t) => (
                            <MyTaskCard
                              key={t.id}
                              task={t}
                              today={today}
                              userId={me}
                              photos={taskPhotos.filter((p) => p.task_id === t.id)}
                              guides={taskGuides[t.id] ?? []}
                              lineItems={taskLineItems?.[t.id] ?? []}
                              roadblocks={(roadblocks.data ?? []).filter((r) => r.task_id === t.id && r.status === 'open')}
                            />
                          ))}
                      </ul>
                    </details>
                  ) : null}
                </>
              )}
            </Section>

            <Button variant="outline" className="h-11 w-full justify-start gap-2 text-base" onClick={() => openSheet('parts')}>
              <Boxes className="size-4" aria-hidden />
              Log parts used
            </Button>

            <div className="hidden lg:block">
              <ActionBar primary={primaryAction} />
            </div>
          </div>
        ) : null}

        {tab === 'devices' ? (
          <div className="flex flex-col gap-4">
            {job.device_id ? <CallDevice deviceId={job.device_id} /> : null}
            <JobDevices jobId={id} propertyId={job.property_id} userId={me ?? null} />
          </div>
        ) : null}

        {tab === 'info' ? (
          <div className="flex flex-col gap-4">
            <Section title="Scope of work">
              <TechCard className="flex flex-col gap-2">
                <ScopeOfWork text={job.scope_of_work} />
                {job.details ? <p className="break-words whitespace-pre-wrap">{job.details}</p> : null}
              </TechCard>
            </Section>

            {job.site_contact ? (
              <Section title="Site contact">
                <TechCard className="flex flex-wrap items-center justify-between gap-2">
                  <p className="break-words">{job.site_contact}</p>
                  {contactPhone ? (
                    <Button variant="outline" className="h-11 gap-1.5 text-base" render={<a href={`tel:${contactPhone}`} />}>
                      <Phone className="size-4" aria-hidden />
                      Call
                    </Button>
                  ) : null}
                </TechCard>
              </Section>
            ) : null}

            <Section title="Materials">
              <TechCard>
                <MaterialsList jobId={id} rows={materials.map((m) => ({ ...m, task: '' }))} mode="all" text="text-base" />
              </TechCard>
            </Section>

            <Section title="Notes and photos">
              <TechCard className="flex flex-col gap-3">
                <p className="text-muted-foreground">About this job only. The office and your crew see it.</p>
                {me ? <NoteForm jobId={id} userId={me} /> : null}
                {log.data ? (
                  <ul className="flex flex-col">
                    {log.data.notes.map((n) => (
                      <LogEntry key={n.id} who={n.author_name} when={n.created_at} text={n.body} photos={n.photos} />
                    ))}
                  </ul>
                ) : log.isError ? (
                  <LoadError phone what="the notes" onRetry={() => log.refetch()} />
                ) : (
                  <p className="text-muted-foreground">Loading…</p>
                )}
              </TechCard>
            </Section>

            <Section title="Problems and requests">
              <TechCard className="flex flex-col gap-3">
                {roadblocks.data ? (
                  <RoadblockList rows={roadblocks.data} />
                ) : roadblocks.isError ? (
                  <LoadError phone what="the problems" onRetry={() => roadblocks.refetch()} />
                ) : null}
                {me ? <MyRequests jobId={id} userId={me} /> : null}
              </TechCard>
            </Section>

            <Button variant="ghost" className="h-11 w-full justify-start gap-2 text-base" onClick={() => openSheet('closeout')}>
              <ClipboardCheck className="size-4" aria-hidden />
              Closeout
            </Button>
          </div>
        ) : null}

        {tab === 'files' ? (
          <div className="flex flex-col gap-4">
            <Section title="Prints">
              <TechCard>
                {files.length === 0 ? (
                  <p className="text-muted-foreground">No prints on this job yet. The office adds them.</p>
                ) : (
                  <ul className="flex flex-col">
                    {files.map((f) => (
                      <li key={f.id}>
                        {f.url ? (
                          <a href={f.url} target="_blank" rel="noreferrer" className="flex min-h-11 items-center break-all underline">
                            {f.file_name}
                          </a>
                        ) : (
                          <span className="flex min-h-11 items-center break-all text-muted-foreground">
                            {f.file_name} (not available)
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </TechCard>
            </Section>

            <Section title="Task photos">
              <TechCard>
                {taskPhotos.length === 0 ? (
                  <p className="text-muted-foreground">No task photos yet.</p>
                ) : (
                  <ul className="flex flex-col">
                    {taskPhotos.map((p) => (
                      <li key={p.id}>
                        {p.url ? (
                          <a href={p.url} target="_blank" rel="noreferrer" className="flex min-h-11 items-center break-all underline">
                            {p.file_name}
                          </a>
                        ) : (
                          <span className="flex min-h-11 items-center break-all text-muted-foreground">{p.file_name}</span>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </TechCard>
            </Section>

            {job.property_id ? (
              <Section title="Site files">
                <TechCard>
                  <SiteFiles propertyId={job.property_id} canEdit={false} customerId={job.customer_id} />
                </TechCard>
              </Section>
            ) : null}
          </div>
        ) : null}

        {tab === 'site' ? (
          <div className="flex flex-col gap-4">
            {job.property_id ? (
              <>
                <Section title="Search this site">
                  <TechCard>
                    <SiteSearch propertyId={job.property_id} customerId={job.customer_id} jobId={id} />
                  </TechCard>
                </Section>
                <Section title="Site notes">
                  <TechCard className="flex flex-col gap-2">
                    <p className="text-muted-foreground">
                      Stays with this address for every future job: gate codes, parking, where the panel is.
                    </p>
                    <SiteNotes propertyId={job.property_id} canEdit={false} customerId={job.customer_id} />
                  </TechCard>
                </Section>
                <Section title="Logins" id="logins">
                  <TechCard>
                    <SiteLogins key={sp.device ?? ''} propertyId={job.property_id} deviceId={sp.device ?? null} />
                  </TechCard>
                </Section>
                <Section title="Other jobs at this site">
                  <TechCard>
                    <SiteOtherJobs jobId={id} />
                  </TechCard>
                </Section>
              </>
            ) : (
              <TechCard>
                <p className="text-muted-foreground">No site linked to this job yet.</p>
              </TechCard>
            )}
          </div>
        ) : null}

        {/* Mobile pinned action bar with quiet Problem + Need material buttons */}
        <div className="lg:hidden">
          <ActionBar
            secondary={
              <>
                <Button variant="outline" className="h-11 flex-1 gap-1.5 text-base" onClick={() => openSheet('problem')}>
                  <AlertTriangle className="size-4 shrink-0" aria-hidden />
                  Report a problem
                </Button>
                <Button variant="outline" className="h-11 flex-1 gap-1.5 text-base" onClick={() => openSheet('material')}>
                  <PackagePlus className="size-4 shrink-0" aria-hidden />
                  Need material
                </Button>
              </>
            }
            primary={primaryAction}
          />
        </div>
      </div>

      <PrintsSheet
        open={activeSheet === 'prints'}
        onOpenChange={(o) => {
          if (!o) closeSheet()
        }}
        jobPrints={files}
        propertyId={job.property_id}
        customerId={job.customer_id}
      />

      <TechSheet
        open={activeSheet === 'problem'}
        onOpenChange={(o) => {
          if (!o) closeSheet()
        }}
        title="Report a problem"
      >
        <div className="flex flex-col gap-4 text-base">
          {me ? <RoadblockForm jobId={id} userId={me} tasks={tasks} open onClose={closeSheet} onSent={() => toast('Sent to the office.')} /> : null}
          {roadblocks.data ? <RoadblockList rows={roadblocks.data} /> : null}
        </div>
      </TechSheet>

      <TechSheet
        open={activeSheet === 'material'}
        onOpenChange={(o) => {
          if (!o) closeSheet()
        }}
        title="Need material"
      >
        <div className="flex flex-col gap-4 text-base">
          {me ? <MaterialRequestForm jobId={id} userId={me} materials={materials} tasks={tasks} open onClose={closeSheet} onSent={() => toast('Requested.')} /> : null}
          {me ? <MyRequests jobId={id} userId={me} /> : null}
        </div>
      </TechSheet>

      <TechSheet
        open={activeSheet === 'parts'}
        onOpenChange={(o) => {
          if (!o) closeSheet()
        }}
        title="Parts used"
      >
        {me ? <PartsUsed jobId={id} userId={me} materials={materials} /> : null}
      </TechSheet>

      <TechSheet
        open={activeSheet === 'switch'}
        onOpenChange={(o) => {
          if (!o) closeSheet()
        }}
        title="Switch job"
      >
        {me && open.data !== undefined ? (
          <CheckInCard job={job} userId={me} tasks={tasks} openEntry={open.data} onCheckedOut={closeSheet} />
        ) : null}
      </TechSheet>

      <TechSheet
        open={activeSheet === 'closeout'}
        onOpenChange={(o) => {
          if (!o) closeSheet()
        }}
        title="Closeout"
      >
        {me ? <CrewCloseout jobId={id} userId={me} mine /> : null}
      </TechSheet>

      <TechSheet
        open={activeSheet === 'report'}
        onOpenChange={(o) => {
          if (!o) closeSheet()
        }}
        title="Daily report"
      >
        <div className="flex flex-col gap-5 text-base">
          {me ? <DailyReportForm jobId={id} userId={me} entries={time.data ?? []} /> : null}
          {me && open.data !== undefined ? (
            <CheckInCard job={job} userId={me} tasks={tasks} openEntry={open.data} onCheckedOut={closeSheet} />
          ) : null}
        </div>
      </TechSheet>

      {me ? (
        <CheckoutFlow
          open={activeSheet === 'checkout'}
          onOpenChange={(o) => {
            if (!o) closeSheet()
          }}
          jobId={id}
          propertyId={job.property_id}
          userId={me}
          tasks={tasks}
          materials={materials}
          existingTaskPhotos={taskPhotos}
          openEntry={checkedInHere ? (open.data ?? null) : null}
          now={now}
        />
      ) : null}
    </AppShell>
  )
}
