// Crew-safe pure logic for the six-slide tech check-out flow. Zero money imports.

export type TaskAnswer = {
  taskId: string
  answer: 'finished' | 'started' | 'not_today'
  done?: number
  total?: number
  unit?: string
}

export interface CheckoutDraft {
  v: 1
  userId: string
  jobId: string
  day: string
  reportId: string
  answers: TaskAnswer[]
  taskPhotos: Record<string, string[]>
  otherPhotos: string[]
  blocker: 'none' | 'problem' | 'material' | null
  workDone: string
  teamNote: string
  leftAt: string | null
  // when Send was first tapped; a retry reports and checks out at this time
  sentAt?: string
  step: number
}

// Per tech, so a shared phone never hands one tech another's answers.
export const draftKey = (userId: string, jobId: string, day: string) => `lve.checkout.${userId}.${jobId}.${day}`

export function loadDraft(userId: string, jobId: string, day: string): CheckoutDraft | null {
  try {
    // A draft from another day can never be sent (one report per day): drop it.
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i)
      if (k?.startsWith('lve.checkout.') && !k.endsWith(`.${day}`)) localStorage.removeItem(k)
    }
    const raw = localStorage.getItem(draftKey(userId, jobId, day))
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<CheckoutDraft> | null
    if (
      !parsed ||
      parsed.v !== 1 ||
      parsed.userId !== userId ||
      parsed.jobId !== jobId ||
      parsed.day !== day ||
      typeof parsed.reportId !== 'string' ||
      !Array.isArray(parsed.answers)
    ) {
      return null
    }
    return parsed as CheckoutDraft
  } catch {
    return null
  }
}

export function saveDraft(d: CheckoutDraft): void {
  try {
    localStorage.setItem(draftKey(d.userId, d.jobId, d.day), JSON.stringify(d))
  } catch {
    // Storage unavailable or full: the screen still works in memory.
  }
}

export function clearDraft(userId: string, jobId: string, day: string): void {
  try {
    localStorage.removeItem(draftKey(userId, jobId, day))
  } catch {
    // Ignore storage failures on clear.
  }
}

// "Pull cable to IDF: 6 of 15 cables. Mount lobby domes: finished."
export function workDoneText(answers: TaskAnswer[], titles: Record<string, string>): string {
  const parts: string[] = []
  for (const a of answers) {
    if (a.answer === 'not_today') continue
    const title = titles[a.taskId] ?? 'Task'
    if (a.answer === 'finished') {
      parts.push(`${title}: finished.`)
    } else if (a.done !== undefined && a.total !== undefined) {
      const unit = a.unit?.trim() ? ` ${a.unit.trim()}` : ''
      parts.push(`${title}: ${a.done} of ${a.total}${unit}.`)
    } else if (a.done !== undefined) {
      const unit = a.unit?.trim() ? ` ${a.unit.trim()}` : ''
      parts.push(`${title}: ${a.done}${unit}.`)
    } else {
      parts.push(`${title}: started.`)
    }
  }
  return parts.join(' ')
}

// Answers that can still be sent: the task is still the tech's and still open.
// A task the office closed or moved on since the answer was given would fail every retry.
export function liveAnswers(answers: TaskAnswer[], tasks: { id: string; status: string }[]): TaskAnswer[] {
  const open = new Set(tasks.filter((t) => ['todo', 'scheduled', 'in_progress'].includes(t.status)).map((t) => t.id))
  return answers.filter((a) => open.has(a.taskId))
}

// Quarter hours from check-in to leave time, clamped to [0.25, 24].
export function reportHours(startedAt: string, leftAt: Date): number {
  const raw = (leftAt.getTime() - new Date(startedAt).getTime()) / 3_600_000
  const rounded = Math.round(raw * 4) / 4
  return Math.min(24, Math.max(0.25, rounded))
}

// Task IDs marked Finished that require a photo and do not yet have one attached.
export function photosMissing(
  answers: TaskAnswer[],
  tasks: { id: string; requires_photo: boolean }[],
  taskPhotos: Record<string, unknown[]>,
): string[] {
  const reqById = new Map(tasks.map((t) => [t.id, t.requires_photo]))
  const missing: string[] = []
  for (const a of answers) {
    if (a.answer !== 'finished') continue
    if (!reqById.get(a.taskId)) continue
    if ((taskPhotos[a.taskId]?.length ?? 0) === 0) {
      missing.push(a.taskId)
    }
  }
  return missing
}

export const SEND_STEPS = ['photos', 'progress', 'status', 'report', 'checkout'] as const
export type SendStep = (typeof SEND_STEPS)[number]

export interface CheckoutDeps {
  photos: () => Promise<void>
  progress: () => Promise<void>
  status: () => Promise<void>
  report: () => Promise<void>
  checkout: () => Promise<void>
}

export async function runCheckout(
  steps: readonly SendStep[],
  deps: CheckoutDeps,
  completed: Set<SendStep> = new Set(),
  onStep?: (step: SendStep, state: 'running' | 'done' | 'error', error?: string) => void,
): Promise<{ ok: true; completed: Set<SendStep> } | { ok: false; failedStep: SendStep; error: string; completed: Set<SendStep> }> {
  for (const step of steps) {
    if (completed.has(step)) continue
    onStep?.(step, 'running')
    try {
      await deps[step]()
      completed.add(step)
      onStep?.(step, 'done')
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Something went wrong'
      onStep?.(step, 'error', msg)
      return { ok: false, failedStep: step, error: msg, completed }
    }
  }
  return { ok: true, completed }
}
