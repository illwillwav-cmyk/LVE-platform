export type ImportPhase = 'jobs' | 'details'
export type ImportPage = { imported?: number; done?: boolean; total?: number; cursor?: string | number | null; busy?: boolean; skipped?: string[]; missing?: number }
// missing: jobs Jobber did not return so far (deleted or hidden there); they keep what was imported before.
export type ImportProgress = { phase: ImportPhase; n: number; m: number; missing?: number }

async function runPhase(
  phase: ImportPhase,
  post: (body: { restart: boolean }) => Promise<ImportPage>,
  onProgress: (p: ImportProgress) => void,
  shouldStop: () => boolean,
  initialRestart: boolean,
  wait: (ms: number) => Promise<void>,
): Promise<'done' | 'stopped'> {
  let restart = initialRestart
  let n = 0
  let last: string | number | null = null
  let busy = 0
  let missing = 0
  for (;;) {
    const r = await post({ restart })
    // The customer sync can still be finishing on the server after the browser stopped waiting: give it up to 2 minutes.
    if (r.busy) {
      if (++busy > 12) throw new Error('Another Jobber import is running; try again in a few minutes')
      await wait(10_000)
      continue
    }
    busy = 0
    restart = false
    n += r.imported ?? 0
    missing += r.missing ?? 0
    onProgress({ phase, n, m: r.total ?? 0, ...(missing > 0 && { missing }) })
    if (shouldStop()) return 'stopped'
    if (r.done) return 'done'
    if (r.cursor === null || r.cursor === undefined || r.cursor === '' || r.cursor === last) {
      throw new Error('The import is not moving forward. Try again later.')
    }
    last = r.cursor
  }
}

// Posts one page at a time until done (jobs, then job details when postDetails is given).
// Throws a plain-English message on busy or no progress; Stop takes effect after the current page.
export async function runJobsImport(
  post: (body: { restart: boolean }) => Promise<ImportPage>,
  onProgress: (p: ImportProgress) => void,
  shouldStop: () => boolean,
  restart = true,
  syncCustomers?: () => Promise<{ skipped?: boolean }>,
  wait: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
  postDetails?: (body: { restart: boolean }) => Promise<ImportPage>,
  startPhase: ImportPhase = 'jobs',
): Promise<void> {
  // A fresh run syncs customers first, in a request of its own, so every job can find its site. That request can outlast the
  // browser's wait (HTTP 504) while the server still finishes it, or be skipped as fresh, so either way the jobs go ahead;
  // a busy lease is reported by the first jobs page itself.
  if (startPhase === 'jobs') {
    if (restart && syncCustomers) await syncCustomers().catch(() => undefined)
    const outcome = await runPhase('jobs', post, onProgress, shouldStop, restart, wait)
    if (outcome === 'stopped' || !postDetails) return
    // Continuing a stopped jobs phase also continues the details from where they stopped, not from the top.
    await runPhase('details', postDetails, onProgress, shouldStop, restart, wait)
    return
  }
  if (!postDetails) return
  await runPhase('details', postDetails, onProgress, shouldStop, restart, wait)
}
