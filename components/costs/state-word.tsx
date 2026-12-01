// Office only. "Near" and "Over" are always written; the colour only backs the word up.
import type { BudgetState } from '@/lib/job-costing'

export function StateWord({ state }: { state: BudgetState | null | undefined }) {
  if (state === 'over') return <span className="font-medium text-red-700 dark:text-red-400">Over</span>
  if (state === 'near') return <span className="font-medium text-amber-700 dark:text-amber-400">Near</span>
  return null
}

const rank = { ok: 0, near: 1, over: 2 } as const
export const worst = (...states: (BudgetState | null)[]): BudgetState | null =>
  states.reduce<BudgetState | null>((w, s) => (s && (!w || rank[s] > rank[w]) ? s : w), null)
