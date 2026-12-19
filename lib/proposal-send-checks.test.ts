import { describe, expect, it } from 'vitest'
import type { CheckResult } from '@/lib/checks'
import { sendGate } from '@/lib/proposal-send-checks'

const r = (starterNo: number | null, over: Partial<CheckResult> = {}): CheckResult => ({
  key: `k${starterNo}`, ruleId: 'r', starterNo, severity: 'warning', sectionId: null, part: '', lineIds: [],
  message: `rule ${starterNo}`, shortfall: 1, fix: null, dismissed: false, ...over,
})
const totals = (zeroCost = 0, missingRate = 0) => ({ warnings: { zeroCost, missingRate } })

describe('sendGate (audit #5: money checks at Send)', () => {
  it('stops for open money checks, rules 23 to 26 only', () => {
    const g = sendGate(totals(), [r(1), r(22), r(23), r(24), r(25), r(26), r(27), r(null)])
    expect(g?.money.map((x) => x.starterNo)).toEqual([23, 24, 25, 26])
  })
  it('leaves out ignored ones and notes', () =>
    expect(sendGate(totals(), [r(23, { dismissed: true }), r(24, { severity: 'note' })])).toBeNull())
  it('no money checks and no $0 lines: no box', () => expect(sendGate(totals(), [r(19)])).toBeNull())
  it('$0 lines alone still open the box', () => expect(sendGate(totals(1, 2), [])).toEqual({ zero: 3, money: [] }))
  it('both together in one box', () => expect(sendGate(totals(1), [r(24)])).toEqual({ zero: 1, money: [r(24)] }))
})
