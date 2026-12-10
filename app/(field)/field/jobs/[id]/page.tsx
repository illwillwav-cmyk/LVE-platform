'use client'

import { useQuery } from '@tanstack/react-query'
import Link from 'next/link'
import { lazy, Suspense, use, useMemo } from 'react'
import { CrewCloseout } from '@/components/closeout/crew-closeout'
import { BudgetSection } from '@/components/field/budget-section'
import { FieldLog } from '@/components/job/field-log'
import { JobRequests } from '@/components/job/material-requests'
import { PlanTab } from '@/components/job/plan-tab'
import { ProgressStrip } from '@/components/job/progress-strip'
import { TimeOnSite } from '@/components/job/time-on-site'
import { LoadError } from '@/components/load-error'
import { LargeTitle } from '@/components/tech/ui/large-title'
import { Roadblocks } from '@/components/roadblock/roadblock-list'
import { JobPlans } from '@/components/plans/job-plans'
import { UploadPlans } from '@/components/plans/upload-plans-dialog'
import { OpenTaskButton, TaskViews } from '@/components/task/task-views'
import { CheckInCard, meQuery, useMyOpenEntry } from '@/components/tech/check-in-card'
import { MaterialPickupCard } from '@/components/tech/material-pickup-card'
import { MaterialRequestForm } from '@/components/tech/material-request-form'
import { NoteForm } from '@/components/tech/note-form'
import { useInstructionGate } from '@/components/tech/special-instruction'
import { ScopeOfWork } from '@/components/tech/scope-of-work'
import { fieldLogQuery } from '@/lib/field-log'
import { jobLabel, profilesQuery } from '@/lib/job-common'
import { fetchJobFiles, jobFilesKey } from '@/lib/job-files'
import { SiteOtherJobs } from '@/components/tech/site-other-jobs'
import { useFieldOffice, useReadOnly } from '@/components/view-as/context'
import { fetchFieldJob, fieldJobKey, JOB_GONE } from '@/lib/jobs'
import { createClient } from '@/lib/supabase/client'
import { fetchTasks, tasksKey } from '@/lib/tasks'

// Office only: its chunk is fetched only when rendered, so a supervisor's browser never loads it (a client component
// imported statically would be bundled with the page for everyone). lib/field-wall.test.ts allows just this edge.
const OfficeDetail = lazy(() => import('@/components/field/office-detail').then((m) => ({ default: m.OfficeDetail })))

const fieldJobHref = (jobId: string) => `/field/jobs/${jobId}`

// Each part of the page is a <section> directly under the layout's <main>, opening with its <h2>.
function Section({ title, id, children }: { title: string; id?: string; children?: React.ReactNode }) {
  return (
    <section id={id} className="mt-6 flex scroll-mt-16 flex-col gap-2 text-base">
      <h2 className="text-lg font-semibold">{title}</h2>
      {children}
    </section>
  )
}

// One active job for a supervisor: everything the crew has, plus everyone's work, the hours and material budget and the BOM.
export default function FieldJobPage({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ visit?: string }>
}) {
  // The Office detail panel: office users only, never while viewing as (the field layout decides it from the session).
  const office = useFieldOffice()
  const { id } = use(params)
  const newVisit = use(searchParams).visit === 'new'   // a call just taken opens its visit dialog
  const load = useQuery({
    queryKey: fieldJobKey(id), queryFn: () => fetchFieldJob(createClient(), id), refetchInterval: 15_000,
    retry: (count, error) => error.message !== JOB_GONE && count < 3,
  })
  // The same queries TaskViews and the field log run, so nothing is read twice.
  const tasks = useQuery({ queryKey: tasksKey(id), queryFn: () => fetchTasks(createClient(), id), refetchInterval: 15_000, enabled: !!load.data })
  const log = useQuery({ ...fieldLogQuery(id), enabled: !!load.data })
  // A link to a print works for 10 minutes; re-reading every 5 keeps the ones on screen good.
  const prints = useQuery({ queryKey: [...jobFilesKey(id), 'print'], queryFn: () => fetchJobFiles(createClient(), id, ['print']),
    refetchInterval: 5 * 60_000, enabled: !!load.data })
  // Viewing as a supervisor (office, read only): nothing acts as "me" (check-in, notes, requests, closeout), and the
  // other write controls are disabled.
  const { readOnly } = useReadOnly()
  const { data: signedIn } = useQuery(meQuery)
  const me = readOnly ? undefined : signedIn
  const { data: profiles } = useQuery(profilesQuery)
  const open = useMyOpenEntry(me || undefined)
  // A supervisor put on a task here gets its special instruction like a tech: on opening the job, once a day each.
  const myTasks = useMemo(() => (me ? (tasks.data ?? []).filter((t) => t.assigneeIds.includes(me)) : []), [me, tasks.data])
  const instructions = useInstructionGate({ jobId: id, tasks: myTasks, me, enabled: !!tasks.data && load.data?.job.status === 'active' })
  // ...and when they start one from the task list, board, dialog or a plan pin.
  const gate = me ? { me, gate: instructions.gate } : undefined

  if (!load.data) {
    // Row-level security returns no complete or cancelled job to a supervisor (viewing as one: the same, below).
    if (load.error?.message === JOB_GONE) {
      return (
        <div className="flex flex-col gap-2 text-base">
          <p>This job is closed.</p>
          <Link href="/field" className="flex h-11 items-center self-start underline">Back to Home</Link>
        </div>
      )
    }
    return load.isError ? <LoadError phone what="the job" onRetry={() => load.refetch()} /> : <p className="text-ink-muted">Loading…</p>
  }
  const { job } = load.data
  // Office deep-linking (row-level security shows them closed jobs) and viewing as: the same as a supervisor gets.
  if (job.status !== 'active') {
    return (
      <div className="flex flex-col gap-2 text-base">
        <p>This job is closed.</p>
        {office && <Link href={`/jobs/${id}`} className="flex h-11 items-center self-start underline">Open in the office app</Link>}
        <Link href="/field" className="flex h-11 items-center self-start underline">Back to Home</Link>
      </div>
    )
  }
  // A supervisor put on a task here works it like a tech: checks in and asks for material (the database allows both).
  const mine = myTasks
  // Checked in here and since taken off every task: the card stays so they can still check out.
  const onSiteHere = open.data?.job_id === id
  // Who fixes a punch item: anyone on a task here.
  const crew = [...new Set((tasks.data ?? []).flatMap((t) => t.assigneeIds))]
    .flatMap((uid) => profiles?.filter((p) => p.id === uid) ?? [])

  return (
    <>
      {instructions.modal}
      <div className="flex flex-col gap-1 text-base">
        <LargeTitle back={{ href: '/field/jobs', label: 'Jobs', className: 'lg:hidden' }} eyebrow={jobLabel(job.job_number, job.phase_no)} title={job.title} />
        {job.kind === 'service' && <p className="text-ink-muted">Service call</p>}
        <p className="break-words">{job.customer_name}</p>
        {job.site_address && (
          <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(job.site_address)}`} target="_blank" rel="noreferrer"
            className="flex min-h-11 items-center break-words underline">{job.site_address}</a>
        )}
        {job.site_contact && <p className="break-words">Site contact: {job.site_contact}</p>}
      </div>

      <div className="mt-4"><ProgressStrip jobId={id} unscheduledHref="#unscheduled" /></div>

      {office && <Suspense fallback={<p className="mt-6 text-ink-muted">Loading…</p>}><OfficeDetail jobId={id} /></Suspense>}

      <Section title="Scope of work">
        <ScopeOfWork text={job.scope_of_work} />
        {job.details && <p className="break-words whitespace-pre-wrap">{job.details}</p>}
      </Section>

      {me && (mine.length > 0 || onSiteHere) && (
        <Section title="Check in">
          {open.data !== undefined ? <CheckInCard job={job} userId={me} tasks={mine} openEntry={open.data} />
            : open.isError ? <LoadError phone what="your check-in" onRetry={() => open.refetch()} /> : <p className="text-ink-muted">Loading…</p>}
        </Section>
      )}

      {/* Outside the read-only fieldset: viewing as still pans, zooms and opens pins; JobPlans hides every write. */}
      <Section title="Plans" id="plans">
        <div className="[--pin-fab-bottom:4.5rem]">
          <JobPlans jobId={id} estimateId={job.estimate_id} role={office ? 'office' : 'supervisor'} me={me} readOnly={readOnly}
            uploads={<UploadPlans jobId={id} readOnly={readOnly} />}
            taskBody={(pin) => pin.task_id && <OpenTaskButton jobId={id} taskId={pin.task_id} canDelete={false} jobHref={fieldJobHref} readOnly={readOnly} instructions={gate} />} />
        </div>
      </Section>

      <fieldset disabled={readOnly} className="contents">
      <Section title="Roadblocks" id="roadblocks">
        <Suspense fallback={<p className="text-ink-muted">Loading…</p>}>
          <Roadblocks jobId={id} office={false} jobHref={fieldJobHref} phone />
        </Suspense>
      </Section>

      <Section title="Tasks">
        <Suspense fallback={<p className="text-ink-muted">Loading…</p>}>
          <TaskViews jobId={id} jobHref={fieldJobHref} canDelete={false} instructions={gate} />
        </Suspense>
      </Section>

      <Section title="Timeline" id="plan">
        <PlanTab jobId={id} readOnly={readOnly} jobHrefPrefix="/field/jobs" newVisit={newVisit} />
      </Section>
      </fieldset>

      {job.kind === 'install' && (
        <Section title="Closeout" id="closeout">
          {me && <CrewCloseout jobId={id} userId={me} crew={crew} />}
        </Section>
      )}

      <Section title="Notes and reports">
        {me && <NoteForm jobId={id} userId={me} />}
        <FieldLog jobId={id} readOnly time={false} />
      </Section>

      <Section title="Material pickup &amp; site inventory">
        <MaterialPickupCard jobId={id} />
      </Section>

      <Section title="Material requests">
        {me && mine.length > 0 && <MaterialRequestForm jobId={id} userId={me} materials={load.data.materials} />}
        <JobRequests jobId={id} readOnly />
      </Section>

      <div className="mt-6">
        {log.data ? <TimeOnSite jobId={id} reports={log.data.reports} readOnly correct={false} />
          : log.isError ? <LoadError phone what="the time on site" onRetry={() => log.refetch()} /> : null}
      </div>

      <Section title="Budget">
        <BudgetSection data={load.data} />
      </Section>

      <Section title="Prints">
        {!prints.data ? (
          prints.isError ? <LoadError phone what="the prints" onRetry={() => prints.refetch()} /> : <p className="text-ink-muted">Loading…</p>
        ) : prints.data.length === 0 ? <p className="text-ink-muted">No prints on this job.</p> : (
          <ul className="flex flex-col">
            {prints.data.map((f) => (
              <li key={f.id}>
                {f.url
                  ? <a href={f.url} target="_blank" rel="noreferrer" className="flex min-h-11 items-center break-all underline">{f.file_name}</a>
                  : <span className="flex min-h-11 items-center break-all text-ink-muted">{f.file_name} (not available)</span>}
              </li>
            ))}
          </ul>
        )}
        {job.property_id && (
          <p className="flex flex-wrap items-center gap-x-2">
            Device schedule:
            <a href={`/sites/${job.property_id}/device-schedule?format=xlsx&job=${id}`} className="flex min-h-11 items-center underline">Excel</a>
            ·
            <a href={`/sites/${job.property_id}/device-schedule?format=pdf&job=${id}`} className="flex min-h-11 items-center underline">PDF</a>
          </p>
        )}
      </Section>

      <Section title="Other jobs at this site">
        <SiteOtherJobs jobId={id} />
      </Section>
    </>
  )
}
