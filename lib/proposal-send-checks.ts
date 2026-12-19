import type { CheckResult } from '@/lib/checks'
import type { EstimateTotals } from '@/lib/pricing'

// The money checks (below cost, margin floor, unit cost off the catalogue, cable priced per box) that stop Send.
// Other checks stay out of the box so people don't learn to click past it.
const MONEY = [23, 24, 25, 26]

// What the Send box shows, or null to send straight away: the $0 lines (rules 21, 22) and the open money checks.
export function sendGate(totals: Pick<EstimateTotals, 'warnings'>, results: CheckResult[]): { zero: number; money: CheckResult[] } | null {
  const zero = totals.warnings.zeroCost + totals.warnings.missingRate
  const money = results.filter((r) => !r.dismissed && r.severity === 'warning' && r.starterNo !== null && MONEY.includes(r.starterNo))
  return zero > 0 || money.length > 0 ? { zero, money } : null
}
