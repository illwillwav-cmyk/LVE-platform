'use client'

import { useQuery } from '@tanstack/react-query'
import { AlertTriangle, Boxes, Check, ChevronLeft, ClipboardCheck, FileText, MoreHorizontal, PackagePlus, Phone } from 'lucide-react'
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
import { JobPlans } from '@/components/plans/job-plans'
import { MyTaskCard, type ProblemRef } from '@/components/tech/my-task-card'
import { NoteForm } from '@/components/tech/note-form'
import { PartsUsed } from '@/components/tech/parts-used'
import { PrintsSheet } from '@/components/tech/prints-sheet'
import { ProblemSend, RoadblockForm } from '@/components/tech/roadblock-form'
import { RoadblockList } from '@/components/tech/roadblock-list'
import { ScopeOfWork } from '@/components/tech/scope-of-work'
import { SiteOtherJobs } from '@/components/tech/site-other-jobs'
import { useInstructionGate } from '@/components/tech/special-instruction'
import { TodayLists, VisitNotes } from '@/components/tech/today-list'
import { SiteLogins } from '@/components/vault/site-logins'
import { ActionBar } from '@/components/tech/ui/action-bar'
import { AppShell } from '@/components/tech/ui/app-shell'
import { TechCard } from '@/components/tech/ui/card'
import { LargeTitle, SECTION_LABEL } from '@/components/tech/ui/large-title'
import { TechSheet, useSheetParam } from '@/components/tech/ui/sheet'
import { Button } from '@/components/ui/button'
import { MonoId } from '@/components/ui/status-chip'
import { fieldLogQuery } from '@/lib/field-log'
import { jobLabel } from '@/lib/job-common'
import { fetchPinCodes, pinCodesKey } from '@/lib/plans'
import { fetchJobRoadblocks, jobRoadblocksKey } from '@/lib/roadblocks'
import { fetchMySchedules, mySchedulesKey } from '@/lib/schedule'
import { useViewAs } from '@/components/view-as/context'
import { createClient } from '@/lib/supabase/client'
import { fetchMyJob, fetchMyJobs, localToday, myJobKey, myJobsKey } from '@/lib/tech'
import type { TaskRow } from '@/lib/tasks'
import { elapsedLabel, fetchMyTime, myTimeKey } from '@/lib/time'
import { jobVisitCard, phoneFrom, todayCards } from '@/lib/today'

const NO_TASKS: TaskRow[] = []

const TABS = [
  { id: 'tasks', label: 'Tasks' },
  { id: 'plans', label: 'Plans' },
  { id: 'devices', label: 'Devices' },
  { id: 'info', label: 'Info' },
  { id: 'files', label: 'Files' },
  { id: 'site', label: 'Site' },
] as const
type Tab = (typeof TABS)[number]['id']

function Section({ title, id, children }: { title: string; id?: string; children?: React.ReactNode }) {
  return (
    <section id={id} className="flex flex-col gap-2.5 text-base">
      <h2 className={SECTION_LABEL}>{title}</h2>
      {children}
    </section>
  )
}

export default function MyJobPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ view?: string; sheet?: string; device?: string; pin?: string }>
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
  const viewAs = useViewAs()
  // Reloads every minute and on coming back to the app, so an instruction the office adds meanwhile pops (offline: paused).
  const load = useQuery({ queryKey: myJobKey(id), queryFn: () => fetchMyJob(createClient(), id, viewAs?.id), refetchInterval: 60_000, refetchOnWindowFocus: 'always' })
  // One wave with the job: row-level security gives these nothing for a job the tech can't see, and `load` shows that.
  const log = useQuery(fieldLogQuery(id))
  // Viewing as a tech (office, read only): `who` is the tech, for what is shown; `me` (who acts: check-in, notes,
  // requests, parts, closeout) is nobody, so those forms are not shown, and the task cards' controls are disabled.
  const { data: signedIn } = useQuery(meQuery)
  const me = viewAs ? undefined : signedIn
  const who = viewAs?.id ?? me
  const open = useMyOpenEntry(me || undefined)
  const time = useQuery({ queryKey: myTimeKey(id), queryFn: () => fetchMyTime(createClient(), id, who!), enabled: !!who })
  const roadblocks = useQuery({ queryKey: jobRoadblocksKey(id), queryFn: () => fetchJobRoadblocks(createClient(), id), refetchInterval: 15_000 })
  // T-1 / P-1 on the cards, the same codes as on the plan; persisted (under `my`).
  const pinRefs = useQuery({ queryKey: pinCodesKey(id), queryFn: () => fetchPinCodes(createClient(), id), staleTime: 60_000 })

  // Desktop left-column Today list data (already cached from /my).
  const allJobs = useQuery({ queryKey: myJobsKey, queryFn: () => fetchMyJobs(createClient(), viewAs?.id), staleTime: 30_000 })
  const mySchedule = useQuery({ queryKey: mySchedulesKey, queryFn: () => fetchMySchedules(createClient(), who!), enabled: !!who, staleTime: 60_000 })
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
  // Special instructions on my tasks: pop on opening the job and on Start, once a day each (never in View as).
  const instructions = useInstructionGate({ jobId: id, tasks: load.data?.tasks ?? NO_TASKS, me, enabled: !!load.data })

  if (load.data === undefined) {
    return load.isError ? <LoadError phone what="the job" onRetry={() => load.refetch()} /> : <p className="text-base text-ink-muted">Loading…</p>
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
  const myDone = finishedTasks.length
  const taskCode = new Map((pinRefs.data ?? []).flatMap((p) => (p.kind === 'task' && p.task_id ? [[p.task_id, p.code] as const] : [])))
  const problemCodes = new Map<string, ProblemRef>((pinRefs.data ?? []).flatMap((p) => (p.kind === 'problem' && p.roadblock_id ? [[p.roadblock_id, { code: p.code, pinId: p.id }] as const] : [])))
  const card = (t: TaskRow) => (
    <MyTaskCard key={t.id} task={t} today={today} userId={who!} photos={taskPhotos.filter((p) => p.task_id === t.id)} guides={taskGuides[t.id] ?? []}
      lineItems={taskLineItems?.[t.id] ?? []} roadblocks={(roadblocks.data ?? []).filter((r) => r.task_id === t.id && r.status === 'open')}
      code={taskCode.get(t.id)} problemCodes={problemCodes} onStart={(start) => instructions.gate(t, start)} />
  )
  const plans = tab === 'plans'   // Plans get the whole width on a desktop or Surface: no Today list beside the drawing.

  const leftGrouped = allJobs.data
    ? todayCards(mySchedule.data ?? [], allJobs.data, open.data?.job_id ?? null, now)
    : null
  const visitCard = leftGrouped ? jobVisitCard(leftGrouped, id) : null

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
      />
    </div>
  ) : null

  const rightColumn = (
    <div className="flex flex-col gap-3 text-base">
      <TechCard className="flex flex-col gap-2">
        <h2 className="text-base font-semibold">Prints</h2>
        <p className="text-ink-muted">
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
          <p className="break-words text-ink-muted">{job.site_contact}</p>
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
        <Button variant="outline" className="h-11 w-full justify-start gap-2 text-base" disabled={!!viewAs} onClick={() => openSheet('problem')}>
          <AlertTriangle className="size-4" aria-hidden />
          Report a problem{openProblems > 0 ? ` (${openProblems})` : ''}
        </Button>
        <Button variant="outline" className="h-11 w-full justify-start gap-2 text-base" disabled={!!viewAs} onClick={() => openSheet('material')}>
          <PackagePlus className="size-4" aria-hidden />
          Need material
        </Button>
      </TechCard>
    </div>
  )

  const primaryAction = viewAs ? null :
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
    // On Plans from 1024 px the right column goes, so the plan gets the wide three-pane layout.
    <AppShell left={plans ? undefined : leftColumn} right={plans ? undefined : rightColumn} wide={plans}>
      {instructions.modal}
      <div className="flex flex-col gap-4 pb-64 text-base lg:pb-4 [&_button]:scroll-mb-60 [&_a]:scroll-mb-60">
        {load.isError ? <LoadError phone saved what="the job" onRetry={() => load.refetch()} /> : null}
        <div className="flex min-h-11 items-center justify-between gap-2 lg:justify-end">
          <Link href="/my" className="-ml-2 inline-flex min-h-11 items-center gap-0.5 rounded-md px-2 text-[17px] text-navy hover:bg-sunken lg:hidden">
            <ChevronLeft className="size-[22px] stroke-[2.4]" aria-hidden />
            Today
          </Link>
          <div className="flex items-center gap-1">
            <MonoId className="h-7 px-2.5 text-base">{jobLabel(job.job_number, job.phase_no)}</MonoId>
            <Button variant="ghost" className="size-11 rounded-full" aria-label="Job menu: prints" onClick={() => openSheet('prints')}>
              <MoreHorizontal className="size-6" aria-hidden />
            </Button>
          </div>
        </div>
        <LargeTitle eyebrow={job.customer_name} title={job.title} className="-mt-3" />
        {/* The plan gets the phone's screen: no progress card or pills on Plans below 768 px. */}
        {tasks.length > 0 || checkedInHere ? (
          <TechCard className={`flex flex-col gap-2 ${plans ? 'max-md:hidden' : ''}`}>
            {tasks.length > 0 ? (
              <>
                <p className="flex items-baseline justify-between gap-3">
                  <span><b className="text-lg">{myDone}</b> of {tasks.length} tasks done</span>
                  {load.data.jobPercent !== null ? <span className="text-ink-muted tabular-nums">Job {load.data.jobPercent}%</span> : null}
                </p>
                <div className="h-2 overflow-hidden rounded bg-sunken" aria-hidden>
                  <div className="h-full rounded bg-status-done" style={{ width: `${Math.round((100 * myDone) / tasks.length)}%` }} />
                </div>
              </>
            ) : null}
            {checkedInHere && open.data ? (
              <span className="self-start rounded-full bg-primary/10 px-2.5 py-0.5 font-medium text-primary">
                On site {elapsedLabel(open.data.started_at, now)}
              </span>
            ) : null}
          </TechCard>
        ) : null}
        <div className={`flex flex-wrap items-center gap-2 ${plans ? 'max-md:hidden' : ''}`}>
          <Button variant="secondary" className="h-11 gap-1.5 rounded-full px-4 text-base" onClick={() => openSheet('prints')}>
            <FileText className="size-4" aria-hidden />
            Prints
          </Button>
          {job.site_address ? <DirectionsButton address={job.site_address} className="rounded-full border-0 bg-secondary px-4" /> : null}
        </div>

        <nav
          aria-label="This job"
          className="sticky top-14 z-20 -mx-4 bg-page/95 px-4 py-1.5 backdrop-blur sm:-mx-4 sm:px-4 lg:static lg:mx-0 lg:bg-transparent lg:p-0"
        >
          {/* six segments: at 375 px the tray scrolls inside itself, never the page */}
          <div className="flex gap-0.5 overflow-x-auto rounded-[11px] bg-sunken p-0.5">
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => showTab(t.id)}
                aria-current={tab === t.id ? 'page' : undefined}
                className="flex min-h-11 min-w-[4.5rem] flex-1 shrink-0 items-center justify-center rounded-[9px] px-2 text-base font-semibold text-ink2 aria-[current=page]:bg-surface aria-[current=page]:text-ink aria-[current=page]:shadow-card"
              >
                {t.label}
              </button>
            ))}
          </div>
        </nav>

        {tab === 'tasks' ? (
          <div className="flex flex-col gap-4">
            {visitCard ? <VisitNotes card={visitCard} /> : null}
            <BeforeYouGo job={job} userId={who} onSite={checkedInHere} onAllNotes={() => showTab('site')} />
            <MaterialPickupCard jobId={id} />

            <fieldset disabled={!!viewAs} className="contents">
            <Section title="My tasks">
              {tasks.length === 0 ? (
                <TechCard>
                  <p className="text-ink-muted">No tasks are assigned to you on this job.</p>
                </TechCard>
              ) : (
                <>
                  {activeTasks.length > 0 && who ? <ul className="flex flex-col gap-3">{activeTasks.map(card)}</ul> : null}

                  {finishedTasks.length > 0 ? (
                    <details open={activeTasks.length === 0} className="rounded-[14px] border border-line bg-surface shadow-card">
                      <summary className="flex min-h-[52px] cursor-pointer list-none items-center gap-3 px-4 py-2">
                        <span aria-hidden className="grid size-[30px] shrink-0 place-items-center rounded-lg bg-status-done-50 text-status-done-ink"><Check className="size-4" /></span>
                        <span className="flex min-w-0 flex-1 flex-col">
                          <span className="font-semibold"><span className="sr-only">Ready for review &amp; done: </span>{finishedTasks.length} done</span>
                          <span className="truncate text-ink-muted">
                            {finishedTasks.slice(0, 2).map((t) => t.title).join(', ')}{finishedTasks.length > 2 ? `, ${finishedTasks.length - 2} more` : ''}
                          </span>
                        </span>
                        <span aria-hidden className="text-ink-muted">›</span>
                      </summary>
                      <ul className="flex flex-col gap-3 px-3 pb-3">{who ? finishedTasks.map(card) : null}</ul>
                    </details>
                  ) : null}
                </>
              )}
            </Section>
            </fieldset>

            <Button variant="outline" className="h-11 w-full justify-start gap-2 text-base" disabled={!!viewAs} onClick={() => openSheet('parts')}>
              <Boxes className="size-4" aria-hidden />
              Log parts used
            </Button>

            <div className="hidden lg:block">
              <ActionBar primary={primaryAction} />
            </div>
          </div>
        ) : null}

        {tab === 'plans' ? (
          // The FAB sits above the bottom tabs and the action bar (phones), or the action bar alone (md).
          // --plan-h: the plan fills the phone below the header, title, tray, action bar and tab bar (360 px at least).
          <div className="[--pin-fab-bottom:12rem] [--plan-h:max(360px,calc(100dvh-19rem))] md:[--pin-fab-bottom:8.5rem]">
            <JobPlans jobId={id} estimateId={job.estimate_id} role="tech" me={me} readOnly={!!viewAs || job.status !== 'active'} initialPinId={sp.pin}
              problemBody={(pin) => {
                const r = (roadblocks.data ?? []).find((x) => x.id === pin.roadblock_id)
                return r ? <RoadblockList rows={[r]} /> : null
              }}
              taskBody={(pin) => {
                const t = tasks.find((x) => x.id === pin.task_id)
                // Rendered in the pin dialog's portal, outside the Tasks tab's fieldset: read only here too.
                return t && who ? (
                  <fieldset disabled={!!viewAs || job.status !== 'active'} className="contents"><ul>{card(t)}</ul></fieldset>
                ) : <p className="text-ink-muted">This task isn’t assigned to you.</p>
              }} />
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
                <p className="text-ink-muted">About this job only. The office and your crew see it.</p>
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
                  <p className="text-ink-muted">Loading…</p>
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

            <Button variant="ghost" className="h-11 w-full justify-start gap-2 text-base" disabled={!!viewAs} onClick={() => openSheet('closeout')}>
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
                  <p className="text-ink-muted">No prints on this job yet. The office adds them.</p>
                ) : (
                  <ul className="flex flex-col">
                    {files.map((f) => (
                      <li key={f.id}>
                        {f.url ? (
                          <a href={f.url} target="_blank" rel="noreferrer" className="flex min-h-11 items-center break-all underline">
                            {f.file_name}
                          </a>
                        ) : (
                          <span className="flex min-h-11 items-center break-all text-ink-muted">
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
                  <p className="text-ink-muted">No task photos yet.</p>
                ) : (
                  <ul className="flex flex-col">
                    {taskPhotos.map((p) => (
                      <li key={p.id}>
                        {p.url ? (
                          <a href={p.url} target="_blank" rel="noreferrer" className="flex min-h-11 items-center break-all underline">
                            {p.file_name}
                          </a>
                        ) : (
                          <span className="flex min-h-11 items-center break-all text-ink-muted">{p.file_name}</span>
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
                    <p className="text-ink-muted">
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
                <p className="text-ink-muted">No site linked to this job yet.</p>
              </TechCard>
            )}
          </div>
        ) : null}

        {/* Mobile pinned action bar with quiet Problem + Need material buttons */}
        <div className="lg:hidden">
          <ActionBar
            secondary={
              <>
                <Button variant="outline" className="h-11 flex-1 gap-1.5 text-base" disabled={!!viewAs} onClick={() => openSheet('problem')}>
                  <AlertTriangle className="size-4 shrink-0" aria-hidden />
                  Report a problem
                </Button>
                <Button variant="outline" className="h-11 flex-1 gap-1.5 text-base" disabled={!!viewAs} onClick={() => openSheet('material')}>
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
        footer={me ? <ProblemSend formId="report-problem" jobId={id} /> : undefined}
      >
        <div className="flex flex-col gap-4 text-base">
          {me ? (
            <RoadblockForm jobId={id} userId={me} tasks={tasks} open onClose={closeSheet} onSent={() => toast('Sent to the office.')}
              formId="report-problem" jobTag={`${jobLabel(job.job_number, job.phase_no)} · ${job.title}`} />
          ) : null}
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
        {me ? <CrewCloseout jobId={id} userId={me} /> : null}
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
