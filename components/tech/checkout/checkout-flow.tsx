'use client'

import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { SlideBlockers } from '@/components/tech/checkout/slide-blockers'
import { SlideDevices } from '@/components/tech/checkout/slide-devices'
import { SlideNotes } from '@/components/tech/checkout/slide-notes'
import { SlidePhotos } from '@/components/tech/checkout/slide-photos'
import { SlideSummary, type StepStatus } from '@/components/tech/checkout/slide-summary'
import { SlideTasks } from '@/components/tech/checkout/slide-tasks'
import { SlideTime } from '@/components/tech/checkout/slide-time'
import { TechSheet } from '@/components/tech/ui/sheet'
import { Button } from '@/components/ui/button'
import {
  checkoutSendPlan,
  checkoutTimeProblem,
  clearDraft,
  leavingNowAt,
  liveAnswers,
  loadDraft,
  photosMissing,
  reportHours,
  runCheckout,
  saveDraft,
  SEND_STEPS,
  workDoneText,
  type CheckoutDraft,
  type SendStep,
  type TaskAnswer,
} from '@/lib/checkout'
import { fromPhoenixInput } from '@/lib/az-clock'
import { submitDailyReport } from '@/lib/daily-report'
import { fieldLogQuery } from '@/lib/field-log'
import { mySchedulesKey } from '@/lib/schedule'
import type { JobFile } from '@/lib/job-files'
import { createClient } from '@/lib/supabase/client'
import type { TaskRow } from '@/lib/tasks'
import { markStaleAfterSave } from '@/lib/offline-cache'
import { addTaskPhotos, localToday, myJobKey, myJobsKey, setMyTaskStatus, setTaskProgress, type MyJob } from '@/lib/tech'
import { captureLocation, checkOut, checkOutTap, myOpenEntryKey, myTimeKey, type TimeEntry } from '@/lib/time'

// tasks, photos, problems, notes, time, devices today, send
const LAST_STEP = 7

const INITIAL_STEPS: Record<SendStep, StepStatus> = {
  photos: 'idle',
  progress: 'idle',
  status: 'idle',
  report: 'idle',
  checkout: 'idle',
}

function makeFreshDraft(userId: string, jobId: string, day: string): CheckoutDraft {
  return {
    v: 1,
    userId,
    jobId,
    day,
    reportId: crypto.randomUUID(),
    answers: [],
    taskPhotos: {},
    otherPhotos: [],
    blocker: null,
    workDone: '',
    teamNote: '',
    leftAt: null,
    step: 1,
  }
}

export function CheckoutFlow({
  open,
  onOpenChange,
  jobId,
  propertyId,
  userId,
  tasks,
  materials,
  existingTaskPhotos,
  openEntry,
  now,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  jobId: string
  propertyId: string | null
  userId: string
  tasks: TaskRow[]
  materials: MyJob['materials']
  existingTaskPhotos: JobFile[]
  openEntry: TimeEntry | null
  now: Date
}) {
  const queryClient = useQueryClient()
  // Fixed when the sheet opens, so a send that runs past midnight saves and clears the same draft.
  const [day, setDay] = useState(() => localToday())

  const [draft, setDraft] = useState<CheckoutDraft>(() => loadDraft(userId, jobId, day) ?? makeFreshDraft(userId, jobId, day))
  const [blockerFormOpen, setBlockerFormOpen] = useState(false)
  const [reloadedWithoutPhotos, setReloadedWithoutPhotos] = useState(false)
  const [taskFiles, setTaskFiles] = useState<Record<string, File[]>>({})
  const [otherFiles, setOtherFiles] = useState<File[]>([])
  const [notesError, setNotesError] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  const [finished, setFinished] = useState(false)
  const [offlineError, setOfflineError] = useState<string | null>(null)
  const [failedError, setFailedError] = useState<string | null>(null)
  const [stepStates, setStepStates] = useState<Record<SendStep, StepStatus>>(INITIAL_STEPS)
  const completedRef = useRef<Set<SendStep>>(new Set())
  const wasOpenRef = useRef(false)
  const sendingRef = useRef(false)
  const checkoutTriedRef = useRef(false)

  // Re-hydrate from localStorage each time the sheet transitions from closed -> open.
  useEffect(() => {
    if (open && !wasOpenRef.current && !sendingRef.current) {
      const today = localToday()
      setDay(today)
      const saved = loadDraft(userId, jobId, today)
      const next = saved ?? makeFreshDraft(userId, jobId, today)
      setDraft(next)
      const hadSavedPhotoNames =
        Object.values(next.taskPhotos).some((arr) => arr.length > 0) || next.otherPhotos.length > 0
      setReloadedWithoutPhotos(Boolean(saved && hadSavedPhotoNames))
      setNotesError(null)
      setOfflineError(null)
      setFailedError(null)
      setFinished(false)
      setStepStates(INITIAL_STEPS)
      completedRef.current = new Set()
      setBlockerFormOpen(false)
    }
    wasOpenRef.current = open
  }, [jobId, open, userId])

  const updateDraft = useCallback((updater: (prev: CheckoutDraft) => CheckoutDraft) => {
    setDraft((prev) => {
      const next = updater(prev)
      saveDraft(next)
      return next
    })
  }, [])

  const titles = useMemo(() => Object.fromEntries(tasks.map((t) => [t.id, t.title])), [tasks])

  // Merge already-uploaded DB photos with newly selected Files for slide 2 validation.
  const combinedTaskPhotos = useMemo(() => {
    const map: Record<string, unknown[]> = {}
    for (const p of existingTaskPhotos) {
      if (p.task_id) (map[p.task_id] ??= []).push(p)
    }
    for (const [tid, files] of Object.entries(taskFiles)) {
      if (files.length > 0) (map[tid] ??= []).push(...files)
    }
    return map
  }, [existingTaskPhotos, taskFiles])

  const missingPhotos = useMemo(
    () => photosMissing(draft.answers, tasks, combinedTaskPhotos),
    [combinedTaskPhotos, draft.answers, tasks],
  )

  // Step 5 and Send judge "Leaving now" at the same moment: the first Send's on a retry, else now.
  const leaveNow = useMemo(() => leavingNowAt(draft.sentAt, now), [draft.sentAt, now])

  const leaveDate = useMemo(
    () => (draft.leftAt ? fromPhoenixInput(draft.leftAt) : leaveNow),
    [draft.leftAt, leaveNow],
  )

  const computedHours = useMemo(
    () => (openEntry ? reportHours(openEntry.started_at, leaveDate) : 1),
    [leaveDate, openEntry],
  )

  const timeProblem = useMemo(
    () => (openEntry ? checkoutTimeProblem(openEntry, draft.leftAt, leaveNow) : null),
    [draft.leftAt, leaveNow, openEntry],
  )

  function setAnswer(next: TaskAnswer) {
    updateDraft((prev) => {
      const others = prev.answers.filter((a) => a.taskId !== next.taskId)
      return { ...prev, answers: [...others, next] }
    })
  }

  function handleNext() {
    if (draft.step === 2 && missingPhotos.length > 0) return
    if (draft.step === 3) {
      updateDraft((prev) => ({
        ...prev,
        workDone: prev.workDone.trim() ? prev.workDone : workDoneText(prev.answers, titles),
        step: 4,
      }))
      return
    }
    if (draft.step === 4) {
      if (!draft.workDone.trim()) {
        setNotesError('Say what got done today.')
        return
      }
      setNotesError(null)
    }
    if (draft.step === 5 && timeProblem) return
    updateDraft((prev) => ({ ...prev, step: Math.min(LAST_STEP, prev.step + 1) }))
  }

  function handleBack() {
    setNotesError(null)
    // Answers may change after a failed send, so the next Send runs every step again.
    // Each step is safe to repeat: photos already sent are cleared, the report id is fixed, progress re-checks its count.
    if (draft.step === LAST_STEP && !finished) {
      completedRef.current = new Set()
      setStepStates(INITIAL_STEPS)
      setFailedError(null)
    }
    updateDraft((prev) => ({ ...prev, step: Math.max(1, prev.step - 1) }))
  }

  async function handleSend() {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setOfflineError('No signal. Your answers are saved on this phone. Send when you have signal.')
      return
    }
    if (!openEntry) {
      setFailedError('You are not checked in on this job, so there is no time to check out. Check in first.')
      return
    }
    // Checked again here: a draft restored past step 5, or a visit that went stale while the sheet sat open.
    const plan = checkoutSendPlan(openEntry, draft.leftAt, draft.sentAt, new Date())
    if (plan.problem !== null) {
      setFailedError(`${plan.problem} Go back to step 5.`)
      return
    }
    setOfflineError(null)
    setFailedError(null)
    setSending(true)
    sendingRef.current = true

    // The first Send's moment is kept, so a retry hours later still reports and checks out at when the tech left.
    const { sentAt, reportDate, hours } = plan
    if (!draft.sentAt) updateDraft((prev) => ({ ...prev, sentAt }))

    const db = createClient()
    const answers = liveAnswers(draft.answers, tasks)
    const startedAnswers = answers.filter((a) => a.answer === 'started')
    const finishedAnswers = answers.filter((a) => a.answer === 'finished')
    const notStarted = (status: string) => status === 'todo' || status === 'scheduled'

    const result = await runCheckout(
      SEND_STEPS,
      {
        photos: async () => {
          for (const [taskId, files] of Object.entries(taskFiles)) {
            if (!files.length) continue
            const failed = await addTaskPhotos(db, userId, jobId, taskId, files)
            if (failed.length > 0) {
              setTaskFiles((prev) => ({ ...prev, [taskId]: failed }))
              throw new Error('Some task photos did not upload. Try again.')
            }
            setTaskFiles((prev) => ({ ...prev, [taskId]: [] }))
          }
        },
        progress: async () => {
          for (const ans of [...startedAnswers, ...finishedAnswers]) {
            const task = tasks.find((t) => t.id === ans.taskId)
            if (!task) continue
            const total = task.progress_total !== null ? Number(task.progress_total) : ans.total
            // Finished fills the count; Started sends the count the tech gave.
            const done = ans.answer === 'finished' ? total : ans.done
            if (done === undefined) continue
            const seen = Number(task.progress_done ?? 0)
            if (done === seen && task.progress_total !== null) continue
            const needsInitialTotal = task.progress_total === null && ans.total !== undefined
            const res = await setTaskProgress(db, ans.taskId, seen, {
              done,
              ...(needsInitialTotal ? { total: ans.total, unit: ans.unit ?? '' } : {}),
            })
            // A repeat of this same send already landed.
            if (!res.ok && res.current === done) continue
            if (!res.ok) {
              // Spec: never merge silently. The tech sees the new count and adjusts it.
              void queryClient.invalidateQueries({ queryKey: myJobKey(jobId) })
              const title = titles[ans.taskId] ?? 'A task'
              throw new Error(`${title}: updated to ${res.current} by someone else. Go back to step 1 and check the count.`)
            }
          }
        },
        status: async () => {
          for (const ans of startedAnswers) {
            const task = tasks.find((t) => t.id === ans.taskId)
            if (task && notStarted(task.status)) await setMyTaskStatus(db, ans.taskId, 'in_progress')
          }
          for (const ans of finishedAnswers) {
            await setMyTaskStatus(db, ans.taskId, 'review')
          }
        },
        report: async () => {
          const res = await submitDailyReport(db, userId, {
            id: draft.reportId,
            jobId,
            reportDate,
            hours,
            workDone: draft.workDone,
            teamNote: draft.teamNote,
            photos: otherFiles,
          })
          if (!res.ok) throw new Error(res.message)
          if (res.failedPhotos.length > 0) {
            setOtherFiles(res.failedPhotos)
            throw new Error('Some report photos did not upload. Try again.')
          }
          setOtherFiles([])
        },
        checkout: async () => {
          const geo = await captureLocation()
          if (draft.leftAt) {
            await checkOut(db, openEntry.id, fromPhoenixInput(draft.leftAt), geo)
          } else {
            const firstTry = !checkoutTriedRef.current
            checkoutTriedRef.current = true
            await checkOutTap(db, openEntry.id, new Date(sentAt), firstTry, geo)
          }
        },
      },
      completedRef.current,
      (step, state) => {
        setStepStates((prev) => ({ ...prev, [step]: state }))
      },
    )

    setSending(false)
    sendingRef.current = false
    void markStaleAfterSave(queryClient)   // not a useMutation, so the global hook doesn't run: other screens reload when opened
    if (!result.ok) {
      setFailedError(result.error)
      return
    }

    clearDraft(userId, jobId, day)
    setFinished(true)
    void queryClient.invalidateQueries({ queryKey: myJobsKey })
    void queryClient.invalidateQueries({ queryKey: myJobKey(jobId) })
    void queryClient.invalidateQueries({ queryKey: myOpenEntryKey })
    void queryClient.invalidateQueries({ queryKey: myTimeKey(jobId) })
    void queryClient.invalidateQueries({ queryKey: mySchedulesKey })
    void queryClient.invalidateQueries({ queryKey: fieldLogQuery(jobId).queryKey })
  }

  const totalPickedPhotos =
    Object.values(taskFiles).reduce((sum, arr) => sum + arr.length, 0) + otherFiles.length

  const nextDisabled =
    (draft.step === 3 && blockerFormOpen) ||
    (draft.step === 2 && missingPhotos.length > 0) ||
    (draft.step === 5 && Boolean(timeProblem))

  const footer =
    draft.step < LAST_STEP ? (
      <div className="flex items-center gap-2">
        {draft.step > 1 ? (
          <Button type="button" variant="outline" className="h-12 flex-1 text-base" disabled={draft.step === 3 && blockerFormOpen} onClick={handleBack}>
            Back
          </Button>
        ) : null}
        <Button type="button" className="h-12 flex-1 text-base" disabled={nextDisabled} onClick={handleNext}>
          Next
        </Button>
      </div>
    ) : !finished ? (
      <div className="flex items-center gap-2">
        <Button type="button" variant="outline" className="h-12 w-full text-base" disabled={sending} onClick={handleBack}>
          Back
        </Button>
      </div>
    ) : undefined

  return (
    <TechSheet
      open={open}
      // While a send runs the sheet stays open: closing and reopening would start a second send alongside it.
      onOpenChange={(next) => {
        if (!next && sending) return
        onOpenChange(next)
      }}
      title="End my day"
      subtitle={`Step ${draft.step} of ${LAST_STEP}`}
      footer={footer}
    >
      <div className="flex flex-col gap-4">
        <div
          role="progressbar"
          aria-valuenow={draft.step}
          aria-valuemin={1}
          aria-valuemax={LAST_STEP}
          className="h-1.5 w-full overflow-hidden rounded-full bg-muted"
        >
          <div
            className="h-full bg-primary transition-[width] duration-150 motion-reduce:transition-none"
            style={{ width: `${(draft.step / LAST_STEP) * 100}%` }}
          />
        </div>

        {draft.step === 1 ? (
          <SlideTasks tasks={tasks} answers={draft.answers} onSetAnswer={setAnswer} />
        ) : null}

        {draft.step === 2 ? (
          <SlidePhotos
            tasks={tasks}
            answers={draft.answers}
            existingTaskPhotos={existingTaskPhotos}
            taskFiles={taskFiles}
            otherFiles={otherFiles}
            reloadedWithoutPhotos={reloadedWithoutPhotos}
            missingIds={missingPhotos}
            onSetTaskFiles={(tid, files) => {
              setTaskFiles((prev) => ({ ...prev, [tid]: files }))
              updateDraft((prev) => ({
                ...prev,
                taskPhotos: { ...prev.taskPhotos, [tid]: files.map((f) => f.name) },
              }))
            }}
            onSetOtherFiles={(files) => {
              setOtherFiles(files)
              updateDraft((prev) => ({ ...prev, otherPhotos: files.map((f) => f.name) }))
            }}
          />
        ) : null}

        {draft.step === 3 ? (
          <SlideBlockers
            jobId={jobId}
            userId={userId}
            tasks={tasks}
            materials={materials}
            blocker={draft.blocker}
            onSelect={(b) => updateDraft((prev) => ({ ...prev, blocker: b }))}
            onFormOpenChange={setBlockerFormOpen}
          />
        ) : null}

        {draft.step === 4 ? (
          <SlideNotes
            workDone={draft.workDone}
            teamNote={draft.teamNote}
            error={notesError}
            onChangeWorkDone={(v) => {
              setNotesError(null)
              updateDraft((prev) => ({ ...prev, workDone: v }))
            }}
            onChangeTeamNote={(v) => updateDraft((prev) => ({ ...prev, teamNote: v }))}
          />
        ) : null}

        {draft.step === 5 ? (
          <SlideTime
            openEntry={openEntry}
            now={leaveNow}
            leftAt={draft.leftAt}
            onChangeLeftAt={(v) => updateDraft((prev) => ({ ...prev, leftAt: v }))}
          />
        ) : null}

        {draft.step === 6 ? <SlideDevices jobId={jobId} propertyId={propertyId} userId={userId} /> : null}

        {draft.step === LAST_STEP ? (
          <SlideSummary
            answers={draft.answers}
            photoCountTotal={totalPickedPhotos}
            hours={computedHours}
            workDone={draft.workDone}
            teamNote={draft.teamNote}
            sending={sending}
            finished={finished}
            offlineError={offlineError}
            stepStates={stepStates}
            failedError={failedError}
            onSend={() => void handleSend()}
          />
        ) : null}
      </div>
    </TechSheet>
  )
}
