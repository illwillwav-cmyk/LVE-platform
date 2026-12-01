import { describe, expect, it } from 'vitest'
import { ageDays, countable, pipelineRows, pipelineTotals, type EstimateStatus } from './pipeline'
import { projectTotals } from './project'

type R = { id: string; is_project: boolean; parent_estimate_id: string | null; phase_no: number | null; value_cents: number; status: EstimateStatus }
const r = (id: string, status: EstimateStatus, value_cents: number, extra: Partial<R> = {}): R =>
  ({ id, status, value_cents, is_project: false, parent_estimate_id: null, phase_no: null, ...extra })
// Newest first: S (stand-alone), P (project) with phases p1..p3, E (a project with no phases).
const rows: R[] = [r('S', 'draft', 300), r('P', 'draft', 0, { is_project: true }),
  r('p3', 'declined', 200, { parent_estimate_id: 'P', phase_no: 3 }), r('p1', 'accepted', 1000, { parent_estimate_id: 'P', phase_no: 1 }),
  r('p2', 'draft', 500, { parent_estimate_id: 'P', phase_no: 2 }), r('E', 'draft', 0, { is_project: true })]
const any = () => true

describe('pipeline', () => {
  it('totals by status and computes win rate by count', () => {
    const rows: [EstimateStatus, number][] = [['draft',1000],['sent',2000],['viewed',3000],['accepted',4000],['accepted',6000],['declined',5000],['expired',500]]
    const t = pipelineTotals(rows.map(([status, valueCents]) => ({ status, valueCents })))
    expect(t.openValueCents).toBe(6000); expect(t.wonValueCents).toBe(10000); expect(t.winRateBp).toBe(5000)
    expect(t.byStatus.accepted).toEqual({ count: 2, valueCents: 10000 }); expect(t.byStatus.declined.count).toBe(1)
  })
  it('has no win rate until something is decided', () => expect(pipelineTotals([{ status: 'sent', valueCents: 1 }]).winRateBp).toBeNull())
  it('handles an empty list', () => {
    const t = pipelineTotals([])
    expect(t.openValueCents).toBe(0); expect(t.wonValueCents).toBe(0); expect(t.winRateBp).toBeNull(); expect(t.byStatus.sent).toEqual({ count: 0, valueCents: 0 })
  })
  it('counts whole days', () => {
    expect(ageDays('2026-11-01T23:00:00Z', new Date('2026-11-13T01:00:00Z'))).toBe(11)
    expect(ageDays('2026-11-14T00:00:00Z', new Date('2026-11-13T00:00:00Z'))).toBe(0)
  })
  it('lists a project once, its phases beneath in phase order, valued at the sum of the phases', () => {
    const out = pipelineRows(rows, { text: any, rest: any })
    expect(out.map((r) => [r.row.id, r.depth, r.valueCents])).toEqual([['S', 0, 300], ['P', 0, 1500], ['p1', 1, 1000], ['p2', 1, 500], ['p3', 1, 200], ['E', 0, 0]])
    expect(out[1].valueCents).toBe(projectTotals(rows.filter((r) => r.parent_estimate_id === 'P')).valueCents) // the pipeline row and the project page agree
  })
  it('a declined phase is listed under its project but adds nothing to it', () =>
    expect(pipelineRows(rows, { text: any, rest: (r) => r.status === 'declined' }).map((r) => [r.row.id, r.valueCents])).toEqual([['P', 0], ['p3', 200]]))
  it('never counts a project row in the tiles', () => { // Review Focus 5
    const t = pipelineTotals(countable(rows).map((r) => ({ status: r.status, valueCents: r.value_cents })))
    expect(t.wonValueCents).toBe(1000); expect(t.openValueCents).toBe(800); expect(t.byStatus.draft.count).toBe(2)
  })
  it('a status filter keeps the project above the phases that match, valued at those phases', () =>
    expect(pipelineRows(rows, { text: any, rest: (r) => r.status === 'accepted' }).map((r) => [r.row.id, r.valueCents])).toEqual([['P', 1000], ['p1', 1000]]))
  it('searching the project\'s title lists all its phases; searching one phase lists that phase', () => {
    expect(pipelineRows(rows, { text: (r) => r.id === 'P', rest: any }).map((r) => r.row.id)).toEqual(['P', 'p1', 'p2', 'p3'])
    expect(pipelineRows(rows, { text: (r) => r.id === 'p2', rest: any }).map((r) => r.row.id)).toEqual(['P', 'p2'])
  })
  it('hides an empty project when a status filter is on', () =>
    expect(pipelineRows(rows, { text: any, rest: (r) => r.status === 'accepted' }).some((r) => r.row.id === 'E')).toBe(false))
})
