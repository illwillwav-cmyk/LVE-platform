import { describe, expect, it } from 'vitest'
import type { JobCost } from '@/lib/job-costing'
import { atRisk, boardRows, shortName, type BoardInput } from '@/lib/jobs-board'

const cost = (jobId: string, o: { bid?: number; used?: number; sections?: [string, string, number][] } = {}) => ({
  jobId, hasEstimate: (o.bid ?? 0) > 0, valueCents: 4_820_000,
  sections: (o.sections ?? []).map(([sectionId, name, bidHours]) => ({ sectionId, name, bidHours, usedHours: 0, hoursState: 'ok', bidLabourCents: 0, labourCents: 0 })),
  bid: { hours: o.bid ?? 0, labourCents: 0, materialCents: 0, costCents: 0, overheadCents: 0 },
  actual: { hours: o.used ?? 0, labourCents: 0, materialCents: 0, costCents: 0 },
  hoursState: 'ok', costState: 'ok', missingRate: false, uncostedLines: 0, profitIfEndedCents: 0,
}) as JobCost

const input = (o: Partial<BoardInput>): BoardInput => ({ costs: new Map(), tasks: [], visits: [], problems: [], milestones: [], ...o })
const profiles = [{ id: 'u1', full_name: 'Ana Ruiz' }, { id: 'u2', full_name: 'Marco' }]

describe('boardRows', () => {
  it('next visit with crew names, phase from the next milestone, problems, systems and section %', () => {
    const rows = boardRows(input({
      costs: new Map([['j1', cost('j1', { bid: 100, used: 30, sections: [['s1', 'Access control', 60], ['s2', 'Cameras', 40]] })]]),
      tasks: [
        { job_id: 'j1', section_id: 's1', status: 'done', progress_done: 0, progress_total: null },
        { job_id: 'j1', section_id: 's2', status: 'blocked', progress_done: 0, progress_total: null },
      ],
      visits: [
        { job_id: 'j1', starts_at: '2026-12-10T15:00:00Z', job_schedule_assignees: [] },
        { job_id: 'j1', starts_at: '2026-12-08T15:00:00Z', job_schedule_assignees: [{ user_id: 'u1' }, { user_id: 'u2' }] },
      ],
      problems: [{ job_id: 'j1' }, { job_id: 'j2' }],
      milestones: [
        { job_id: 'j1', title: 'Rough-in', reached_on: '2026-12-01', sort_order: 0, created_at: 'a' },
        { job_id: 'j1', title: 'Trim', reached_on: null, sort_order: 1, created_at: 'a' },
      ],
    }), profiles).get('j1')!
    expect(rows.nextVisit).toEqual({ at: '2026-12-08T15:00:00Z', crew: ['Ana R.', 'Marco'] })
    expect(rows.phase).toBe('Trim')
    expect(rows.problems).toBe(1)
    expect(rows.pct).toBe(0.6)
    expect(rows.earnedHours).toBe(60)
    expect([...rows.systems]).toEqual(['access', 'cctv'])
    expect(rows.sectionPct).toEqual([{ name: 'Access control', pct: 1, blocked: false }, { name: 'Cameras', pct: 0, blocked: true }])
    expect(rows.health).toMatchObject({ tone: 'prog', label: 'On plan' }) // the open problem
  })
  it('no milestones: no phase (the list shows the status word); no tasks: no %; no estimate: no health', () => {
    const r = boardRows(input({ costs: new Map([['j1', cost('j1')]]) }), profiles).get('j1')!
    expect([r.phase, r.pct, r.health, r.nextVisit]).toEqual([null, null, null, null])
  })
  it('At risk counts At risk and Watch', () => {
    const rows = boardRows(input({
      costs: new Map([['a', cost('a', { bid: 100, used: 50 })], ['b', cost('b', { bid: 100, used: 2 })], ['c', cost('c')]]),
      tasks: [{ job_id: 'a', section_id: null, status: 'todo', progress_done: 0, progress_total: null }, { job_id: 'b', section_id: null, status: 'todo', progress_done: 0, progress_total: null }],
    }), profiles)
    expect(rows.get('a')!.health).toMatchObject({ tone: 'block', label: '+50 h over' })
    expect(rows.get('b')!.health).toMatchObject({ tone: 'prog', label: '+2 h over' })
    expect(['a', 'b', 'c', 'none'].map((id) => atRisk(rows.get(id)))).toEqual([true, true, false, false])
  })
})

describe('shortName', () => {
  it('first name and last initial', () => {
    expect(shortName('Ana Ruiz')).toBe('Ana R.')
    expect(shortName('Mary Jo van Dyke')).toBe('Mary D.')
    expect(shortName('Cher')).toBe('Cher')
  })
})
