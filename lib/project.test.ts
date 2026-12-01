import { describe, expect, it } from 'vitest'
import type { EstimateStatus } from './pipeline'
import { sumMoney } from './pricing'
import { phaseLabel, phasesNotInLink, projectJobRollup, projectTotals, type ProjectJob } from './project'

const pj = (phase_no: number, status: ProjectJob['status'], sellCents: number): ProjectJob =>
  ({ id: `j${phase_no}${status}`, job_number: 1500, phase_no, title: 'P', status, openTasks: 0, progress: [], money: { ...sumMoney([]), sellCents } })

describe('project', () => {
  it('totals a project from its phases', () =>
    expect(projectTotals([{ status: 'accepted', value_cents: 1000 }, { status: 'draft', value_cents: 500 }, { status: 'declined', value_cents: 200 }]))
      .toEqual({ valueCents: 1500, wonCents: 1000, openCents: 500, accepted: 1, open: 1, total: 3 }))
  it('rolls the live phase jobs up and leaves cancelled ones out of the total', () => {
    const r = projectJobRollup([pj(1, 'active', 593188), pj(2, 'cancelled', 170327), pj(2, 'active', 170327)])
    expect(r.live.map((j) => j.phase_no)).toEqual([1, 2]); expect(r.cancelled).toHaveLength(1); expect(r.total.sellCents).toBe(763515)
  })
  it('says how a sent link differs from the open phases', () => {
    const ph = (phase_no: number, status: EstimateStatus) => ({ phase_no, status })
    expect(phasesNotInLink([1, 2], [ph(1, 'sent'), ph(2, 'declined'), ph(3, 'draft'), ph(4, 'accepted')])).toEqual([3])
    expect(phasesNotInLink([1, 2], [ph(1, 'sent'), ph(2, 'viewed')])).toEqual([]); expect(phasesNotInLink(null, [ph(1, 'draft')])).toEqual([])
  })
  it('labels a phase', () => expect(phaseLabel({ phase_no: 2, estimate_number: 1007 })).toBe('Phase 2 · E-1007'))
})
