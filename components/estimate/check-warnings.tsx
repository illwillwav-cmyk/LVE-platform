'use client'

// Open bid checks listed in the send and accept boxes. They never block: the boxes' buttons do what they always did.
import { useMemo } from 'react'
import { useChecks } from '@/components/estimate/use-checks'
import type { CheckResult } from '@/lib/checks'
import { toPricingInput, type EstimateData } from '@/lib/estimate-data'
import { priceEstimate, type EstimateTotals } from '@/lib/pricing'

const shown = (results: CheckResult[], skip: number[] = []) => results.filter((r) =>
  !r.dismissed && r.severity === 'warning' && !(r.starterNo !== null && skip.includes(r.starterNo)))

// Empty while checks load or after they fail (useChecks returns no results then), so it renders nothing.
export function CheckWarnings({ results, skip }: { results: CheckResult[]; skip?: number[] }) {
  const list = shown(results, skip)
  if (list.length === 0) return null
  return (
    <section aria-label="Open checks" className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-amber-900">
      <p className="font-medium">Open checks</p>
      <ul className="list-disc pl-5">
        {list.map((r) => <li key={r.key} className="break-words">{r.message}</li>)}
      </ul>
    </section>
  )
}

function useResults(data: EstimateData, totals?: EstimateTotals) {
  const priced = useMemo(() => {
    if (totals) return totals
    const { sections, settings } = toPricingInput(data)
    return priceEstimate(sections, settings)
  }, [data, totals])
  return useChecks(data, priced).results
}

// For a box that holds only `data` (or its own totals): checks it and lists the open warnings.
export function EstimateCheckWarnings({ data, totals, skip }: { data: EstimateData; totals?: EstimateTotals; skip?: number[] }) {
  return <CheckWarnings results={useResults(data, totals)} skip={skip} />
}

// One per phase in the project's accept box, so no hook runs in a loop; the heading shows only over a phase that has any.
export function PhaseCheckWarnings({ data, heading }: { data: EstimateData; heading: string }) {
  const results = useResults(data)
  if (shown(results).length === 0) return null
  return (
    <div className="flex flex-col gap-1">
      <p className="font-medium">{heading}</p>
      <CheckWarnings results={results} />
    </div>
  )
}
