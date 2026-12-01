import { describe, expect, it } from 'vitest'
import { runJobsImport, type ImportPage, type ImportProgress } from './import-loop'

const run = (pages: ImportPage[], stopAfter = Infinity, restart?: boolean) => {
  const sent: boolean[] = []
  const progress: ImportProgress[] = []
  let i = 0
  const p = runJobsImport(async (b) => { sent.push(b.restart); return pages[i++] }, (x) => progress.push(x), () => progress.length >= stopAfter, restart,
    undefined, async () => {})
  return { p, sent, progress }
}
const page = (cursor: string | number | null, imported = 10, total = 25): ImportPage => ({ imported, total, done: cursor === null, cursor, skipped: [] })

describe('runJobsImport', () => {
  it('pages until done, summing imported (an empty skipped list is not a stop)', async () => {
    const t = run([page('a'), page('b'), page(null, 5)])
    await t.p
    expect(t.progress.at(-1)).toEqual({ phase: 'jobs', n: 25, m: 25 })
    expect(t.sent).toEqual([true, false, false])
  })
  it('continues without restarting when asked', async () => {
    const t = run([page(null)], Infinity, false)
    await t.p
    expect(t.sent).toEqual([false])
  })
  it('waits and retries while another sync holds the lock, then carries on', async () => {
    const t = run([{ busy: true }, { busy: true }, page(null, 7)])
    await t.p
    expect(t.progress.at(-1)).toEqual({ phase: 'jobs', n: 7, m: 25 })
    expect(t.sent).toEqual([true, true, true])
  })
  it('gives up with its message after 12 busy replies in a row', async () => {
    await expect(run(Array.from({ length: 13 }, () => ({ busy: true }))).p).rejects.toThrow('Another Jobber import is running')
  })
  it('stops when the cursor does not move', async () => {
    await expect(run([page('a'), page('a')]).p).rejects.toThrow('not moving forward')
  })
  it('stops on a missing cursor', async () => {
    await expect(run([{ imported: 1, done: false, cursor: null }]).p).rejects.toThrow('not moving forward')
  })
  it('a restart syncs customers in their own request before the first page', async () => {
    const calls: string[] = []
    await runJobsImport(async (b) => { calls.push(`page:${b.restart}`); return page(null) }, () => {}, () => false, true,
      async () => { calls.push('sync'); return {} })
    expect(calls).toEqual(['sync', 'page:true'])
  })
  it('continuing does not sync customers', async () => {
    const calls: string[] = []
    await runJobsImport(async () => { calls.push('page'); return page(null) }, () => {}, () => false, false,
      async () => { calls.push('sync'); return {} })
    expect(calls).toEqual(['page'])
  })
  it('carries on with the jobs when the customer sync times out or was just done', async () => {
    const calls: string[] = []
    await runJobsImport(async () => { calls.push('page'); return page(null) }, () => {}, () => false, true,
      async () => { throw new Error('HTTP 504') })
    await runJobsImport(async () => { calls.push('page'); return page(null) }, () => {}, () => false, true,
      async () => ({ skipped: true }))
    expect(calls).toEqual(['page', 'page'])
  })
  it('stops after the current page on Stop', async () => {
    const t = run([page('a'), page('b')], 1)
    await t.p
    expect(t.sent).toHaveLength(1)
  })
  it('runs the details phase after jobs finish, reporting phase and counts', async () => {
    const calls: string[] = []
    const progress: ImportProgress[] = []
    const jobPages = [page('a', 2, 4), page(null, 2, 4)]
    const detailPages = [page(2299, 2, 4), page(null, 2, 4)]
    let ji = 0, di = 0
    await runJobsImport(
      async (b) => { calls.push(`jobs:${b.restart}`); return jobPages[ji++] },
      (p) => progress.push(p),
      () => false,
      true,
      async () => { calls.push('sync'); return {} },
      async () => {},
      async (b) => { calls.push(`details:${b.restart}`); return detailPages[di++] },
    )
    expect(calls).toEqual(['sync', 'jobs:true', 'jobs:false', 'details:true', 'details:false'])
    expect(progress).toEqual([
      { phase: 'jobs', n: 2, m: 4 },
      { phase: 'jobs', n: 4, m: 4 },
      { phase: 'details', n: 2, m: 4 },
      { phase: 'details', n: 4, m: 4 },
    ])
  })
  it('does not start details phase when Stop is pressed during jobs', async () => {
    const calls: string[] = []
    await runJobsImport(
      async () => { calls.push('jobs'); return page(null, 2, 2) },
      () => {},
      () => true,
      true,
      undefined,
      async () => {},
      async () => { calls.push('details'); return page(null, 2, 2) },
    )
    expect(calls).toEqual(['jobs'])
  })
  it('resumes the details phase directly without syncing customers or re-running jobs', async () => {
    const calls: string[] = []
    const progress: ImportProgress[] = []
    const detailPages = [page(2298, 2, 4), page(null, 2, 4)]
    let di = 0
    await runJobsImport(
      async () => { calls.push('jobs'); return page(null) },
      (p) => progress.push(p),
      () => false,
      false,
      async () => { calls.push('sync'); return {} },
      async () => {},
      async (b) => { calls.push(`details:${b.restart}`); return detailPages[di++] },
      'details',
    )
    expect(calls).toEqual(['details:false', 'details:false'])
    expect(progress).toEqual([
      { phase: 'details', n: 2, m: 4 },
      { phase: 'details', n: 4, m: 4 },
    ])
  })
  it('continuing the jobs phase continues the details too, and totals the jobs Jobber did not return', async () => {
    const calls: string[] = []
    const progress: ImportProgress[] = []
    const detailPages = [{ ...page(2299, 1, 4), missing: 1 }, { ...page(null, 2, 4), missing: 1 }]
    let di = 0
    await runJobsImport(
      async (b) => { calls.push(`jobs:${b.restart}`); return page(null, 2, 2) },
      (p) => progress.push(p),
      () => false,
      false,
      undefined,
      async () => {},
      async (b) => { calls.push(`details:${b.restart}`); return detailPages[di++] },
    )
    expect(calls).toEqual(['jobs:false', 'details:false', 'details:false'])
    expect(progress.slice(1)).toEqual([{ phase: 'details', n: 1, m: 4, missing: 1 }, { phase: 'details', n: 3, m: 4, missing: 2 }])
  })
})
