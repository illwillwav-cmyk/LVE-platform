import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  clearDraft,
  draftKey,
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

describe('workDoneText', () => {
  it('formats started progress and finished tasks into a readable sentence', () => {
    const answers: TaskAnswer[] = [
      { taskId: 't1', answer: 'started', done: 6, total: 15, unit: 'cables' },
      { taskId: 't2', answer: 'finished' },
      { taskId: 't3', answer: 'not_today' },
    ]
    const titles = { t1: 'Pull cable to IDF', t2: 'Mount lobby domes', t3: 'Patch panel' }
    expect(workDoneText(answers, titles)).toBe('Pull cable to IDF: 6 of 15 cables. Mount lobby domes: finished.')
  })

  it('handles started tasks without a total', () => {
    const answers: TaskAnswer[] = [{ taskId: 't1', answer: 'started' }]
    expect(workDoneText(answers, { t1: 'Rough-in' })).toBe('Rough-in: started.')
  })
})

describe('reportHours', () => {
  it('rounds 7 h 42 min to 7.75', () => {
    const start = '2026-11-28T08:00:00.000Z'
    const left = new Date('2026-11-28T15:42:00.000Z')
    expect(reportHours(start, left)).toBe(7.75)
  })

  it('clamps 5 min to 0.25 and caps at 24', () => {
    const start = '2026-11-28T08:00:00.000Z'
    expect(reportHours(start, new Date('2026-11-28T08:05:00.000Z'))).toBe(0.25)
    expect(reportHours(start, new Date('2026-11-30T08:00:00.000Z'))).toBe(24)
  })
})

describe('photosMissing', () => {
  it('lists finished requires_photo tasks with no attached photos', () => {
    const tasks = [
      { id: 't1', requires_photo: true },
      { id: 't2', requires_photo: true },
      { id: 't3', requires_photo: false },
    ]
    const answers: TaskAnswer[] = [
      { taskId: 't1', answer: 'finished' },
      { taskId: 't2', answer: 'finished' },
      { taskId: 't3', answer: 'finished' },
    ]
    expect(photosMissing(answers, tasks, { t1: ['blob:1'] })).toEqual(['t2'])
  })
})

describe('draft storage', () => {
  const store = new Map<string, string>()

  beforeEach(() => {
    store.clear()
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v) },
      removeItem: (k: string) => { store.delete(k) },
      get length() { return store.size },
      key: (i: number) => [...store.keys()][i] ?? null,
    })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  const sample: CheckoutDraft = {
    v: 1,
    userId: 'u1',
    jobId: 'j1',
    day: '2026-11-28',
    reportId: 'rep-1',
    answers: [{ taskId: 't1', answer: 'started', done: 6, total: 15, unit: 'cables' }],
    taskPhotos: {},
    otherPhotos: [],
    blocker: 'none',
    workDone: 'Pull cable: 6 of 15 cables.',
    teamNote: '',
    leftAt: null,
    step: 3,
  }

  it('round-trips a draft for the same job and day', () => {
    saveDraft(sample)
    expect(draftKey('u1', 'j1', '2026-11-28')).toBe('lve.checkout.u1.j1.2026-11-28')
    expect(loadDraft('u1', 'j1', '2026-11-28')).toEqual(sample)
    clearDraft('u1', 'j1', '2026-11-28')
    expect(loadDraft('u1', 'j1', '2026-11-28')).toBeNull()
  })

  it('returns null for a different day or different job', () => {
    saveDraft(sample)
    expect(loadDraft('u1', 'j2', '2026-11-28')).toBeNull()
    expect(loadDraft('u2', 'j1', '2026-11-28')).toBeNull()   // another tech on the same phone
    expect(loadDraft('u1', 'j1', '2026-11-29')).toBeNull()
    expect(localStorage.getItem(draftKey('u1', 'j1', '2026-11-28'))).toBeNull()   // yesterday's draft is dropped
  })

  it('returns null without throwing when localStorage throws', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => { throw new Error('quota') },
      setItem: () => { throw new Error('quota') },
      removeItem: () => { throw new Error('quota') },
    })
    expect(() => saveDraft(sample)).not.toThrow()
    expect(loadDraft('u1', 'j1', '2026-11-28')).toBeNull()
    expect(() => clearDraft('u1', 'j1', '2026-11-28')).not.toThrow()
  })
})

describe('liveAnswers', () => {
  it('drops answers for tasks that are gone, done, in review or blocked', () => {
    const answers: TaskAnswer[] = ['a', 'b', 'c', 'd', 'e', 'f'].map((taskId) => ({ taskId, answer: 'finished' }))
    const tasks = [
      { id: 'a', status: 'in_progress' }, { id: 'b', status: 'todo' }, { id: 'c', status: 'scheduled' },
      { id: 'd', status: 'done' }, { id: 'e', status: 'review' },
    ]
    expect(liveAnswers(answers, tasks).map((a) => a.taskId)).toEqual(['a', 'b', 'c'])
  })
})

describe('runCheckout', () => {
  it('retries from a failed report step using the same reportId without re-running photos', async () => {
    const calls: string[] = []
    let failReportOnce = true
    const reportIds: string[] = []
    const reportId = 'rep-fixed-id'

    const deps = {
      photos: async () => { calls.push('photos') },
      progress: async () => { calls.push('progress') },
      status: async () => { calls.push('status') },
      report: async () => {
        calls.push('report')
        reportIds.push(reportId)
        if (failReportOnce) {
          failReportOnce = false
          throw new Error('network down')
        }
      },
      checkout: async () => { calls.push('checkout') },
    }

    const done = new Set<SendStep>()
    const first = await runCheckout(SEND_STEPS, deps, done)
    expect(first.ok).toBe(false)
    if (!first.ok) {
      expect(first.failedStep).toBe('report')
      expect(first.error).toBe('network down')
    }
    expect(calls).toEqual(['photos', 'progress', 'status', 'report'])

    const second = await runCheckout(SEND_STEPS, deps, done)
    expect(second.ok).toBe(true)
    expect(calls).toEqual(['photos', 'progress', 'status', 'report', 'report', 'checkout'])
    expect(reportIds).toEqual([reportId, reportId])
  })
})
