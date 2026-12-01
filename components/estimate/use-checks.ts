'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import {
  checkRulesQuery, dismiss, dismissalsKey, fetchDismissals, undismiss, type CheckRule, type Dismissal,
} from '@/lib/check-rules'
import { cableHint, cableHintFeet, runChecks, type CatalogueFacts, type CheckResult } from '@/lib/checks'
import { fetchEstimateData, type EstimateData } from '@/lib/estimate-data'
import { houseStandardsQuery } from '@/lib/house-standards'
import { itemsQuery } from '@/lib/library'
import { optimisticMutationOptions, useOptimisticData } from '@/lib/optimistic'
import type { EstimateTotals } from '@/lib/pricing'
import { fetchProject } from '@/lib/project'
import { createClient } from '@/lib/supabase/client'

export interface Checks {
  results: CheckResult[]
  open: CheckResult[]                 // not dismissed
  byLine: Map<string, string[]>       // line id → messages of open results naming it
  hint: (lineId: string) => { text: string; feet: number } | null
  status: 'loading' | 'error' | 'ready' // no results until ready: the panel must not read as "no checks" meanwhile
  retry: () => void
}

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms)
    return () => clearTimeout(t)
  }, [value, ms])
  return v
}

// A check bug is logged once and shows no checks; it never breaks the editor or a box that sends or accepts.
let logged = false
function safely<T>(fn: () => T, fallback: T): T {
  try {
    return fn()
  } catch (e) {
    if (!logged) console.error('Bid checks failed', e)
    logged = true
    return fallback
  }
}

type DismissalEdit = { type: 'add'; d: Dismissal } | { type: 'remove'; id: string }
const applyDismissal = (ds: Dismissal[], e: DismissalEdit): Dismissal[] => e.type === 'remove'
  ? ds.filter((x) => x.id !== e.id)
  : [...ds.filter((x) => !(x.rule_id === e.d.rule_id && x.section_id === e.d.section_id && x.part === e.d.part)), e.d]
const applyRule = (rs: CheckRule[], e: { id: string; enabled: boolean }): CheckRule[] =>
  rs.map((r) => (r.id === e.id ? { ...r, enabled: e.enabled } : r))
const dismissalEditKey = (estimateId: string) => ['check-dismissal-edit', estimateId]
const ruleEditKey = ['check-rule-edit']

const NO_SIBLINGS: EstimateData[] = []
const EMPTY = { results: [], open: [], byLine: new Map<string, string[]>(), hint: () => null }

export function useChecks(data: EstimateData | undefined, totals: EstimateTotals | undefined): Checks {
  const estimateId = data?.estimate.id ?? ''
  const parentId = data?.estimate.parent_estimate_id ?? null
  const rules = useQuery(checkRulesQuery) // read through shownRules, with unsaved Turn offs
  const standards = useQuery(houseStandardsQuery)
  const items = useQuery(itemsQuery)
  const dismissals = useQuery({ // read through shownDismissals
    queryKey: dismissalsKey(estimateId),
    enabled: !!estimateId,
    queryFn: () => fetchDismissals(createClient(), estimateId),
  })
  const siblings = useQuery({
    queryKey: ['check-siblings', parentId],
    enabled: !!parentId,
    queryFn: async () => {
      const db = createClient()
      const project = await fetchProject(db, parentId!)
      return Promise.all(project.phases.map((p) => fetchEstimateData(db, p.id)))
    },
  })
  const shownRules = useOptimisticData<CheckRule[], { id: string; enabled: boolean }>(checkRulesQuery.queryKey, ruleEditKey, applyRule)
  const shownDismissals = useOptimisticData<Dismissal[], DismissalEdit>(dismissalsKey(estimateId), dismissalEditKey(estimateId), applyDismissal)

  const catalogue = useMemo(() => Object.fromEntries((items.data ?? []).map((i): [string, CatalogueFacts] => [i.id, i])), [items.data])
  const latest = useMemo(() => ({ data, totals }), [data, totals])
  const settled = useDebounced(latest, 300)
  const sibs = parentId ? siblings.data : NO_SIBLINGS
  const ready = !!(settled.data && settled.totals && shownRules && standards.data && items.data && shownDismissals && sibs)

  const queries = [rules, standards, items, dismissals, ...(parentId ? [siblings] : [])]
  const failed = queries.some((q) => q.isError)
  const retry = () => { for (const q of queries) if (q.isError) q.refetch() }

  const result = useMemo(() => {
    if (!ready) return EMPTY
    const d = settled.data!, t = settled.totals!, std = standards.data!
    const results = safely(() => runChecks({ data: d, totals: t, items: catalogue, rules: shownRules!, standards: std,
      siblings: sibs!, dismissals: shownDismissals! }), [])
    const open = results.filter((r) => !r.dismissed)
    const byLine = new Map<string, string[]>()
    for (const r of open) for (const id of new Set(r.lineIds)) byLine.set(id, [...(byLine.get(id) ?? []), r.message])
    const hint = (lineId: string) => safely(() => {
      const text = cableHint(d, t, lineId, std)
      const feet = cableHintFeet(d, t, lineId, std)
      return text && feet !== null ? { text, feet } : null
    }, null)
    return { results, open, byLine, hint }
  }, [ready, settled, standards.data, catalogue, shownRules, sibs, shownDismissals])
  return { ...result, status: ready ? 'ready' : failed ? 'error' : 'loading', retry }
}

// Ignore here, Show again and Turn off for all estimates: shown at once, saved in the background, undone with a message on failure.
export function useCheckActions(estimateId: string) {
  const queryClient = useQueryClient()
  const db = createClient()
  const dismissalOptions = optimisticMutationOptions<Dismissal[], DismissalEdit>({
    queryClient,
    queryKey: dismissalsKey(estimateId),
    mutationKey: dismissalEditKey(estimateId),
    apply: applyDismissal,
    mutationFn: async (e) => {
      if (e.type === 'remove') return undismiss(db, e.id)
      const { rule_id, section_id, part, shortfall } = e.d
      await dismiss(db, estimateId, { rule_id, section_id, part, shortfall })
    },
    errorMessage: (e) => (e.type === 'add' ? 'Couldn’t ignore the check — it is shown again' : 'Couldn’t show the check again'),
  })
  const dismissal = useMutation({
    ...dismissalOptions,
    // The saved row's id replaces the one made here, so Show again deletes the right row.
    onSuccess: async (...args) => {
      await dismissalOptions.onSuccess?.(...args)
      if (args[1].type === 'add') queryClient.invalidateQueries({ queryKey: dismissalsKey(estimateId) })
    },
  })
  const rule = useMutation(optimisticMutationOptions<CheckRule[], { id: string; enabled: boolean }>({
    queryClient,
    queryKey: checkRulesQuery.queryKey,
    mutationKey: ruleEditKey,
    apply: applyRule,
    mutationFn: async ({ id, enabled }) => {
      const { data, error } = await db.from('check_rules').update({ enabled }).eq('id', id).select('id')
      if (error) throw error
      if (!data.length) throw new Error('Not saved')
    },
    errorMessage: (e) => (e.enabled ? 'Couldn’t turn the rule back on' : 'Couldn’t turn the rule off — your change was undone'),
  }))
  return {
    ignore: (r: CheckResult) => dismissal.mutate({ type: 'add', d: {
      id: crypto.randomUUID(), rule_id: r.ruleId, section_id: r.sectionId, part: r.part, shortfall: r.shortfall,
    } }),
    showAgain: (r: CheckResult) => {
      const ds = queryClient.getQueryData<Dismissal[]>(dismissalsKey(estimateId)) ?? []
      const d = ds.find((x) => x.rule_id === r.ruleId && x.section_id === r.sectionId && x.part === r.part)
      if (d) dismissal.mutate({ type: 'remove', id: d.id })
    },
    // Company-wide, so it says so and can be undone on the spot (it is also back on in Settings → Checks).
    turnOff: (r: CheckResult) => rule.mutate({ id: r.ruleId, enabled: false }, {
      onSuccess: () => toast(`${r.starterNo ? `Rule ${r.starterNo}` : 'The rule'} turned off for all estimates.`,
        { action: { label: 'Undo', onClick: () => rule.mutate({ id: r.ruleId, enabled: true }) } }),
    }),
  }
}
