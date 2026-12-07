'use client'

import { useMutation, useQuery, useQueryClient, type QueryKey, type UseQueryResult } from '@tanstack/react-query'
import { useCallback, useMemo, useState } from 'react'
import { useEstimateLive, type Live } from '@/components/estimate/estimate-live'
import {
  applyEdit, estimateKey, fetchEstimateData, saveEdit, toPricingInput, VersionLockedError,
  type EstimateData, type EstimateEdit,
} from '@/lib/estimate-data'
import { ownWrite, OwnWrites } from '@/lib/estimate-live'
import { optimisticMutationOptions, useOptimisticData } from '@/lib/optimistic'
import { priceEstimate, type EstimateTotals } from '@/lib/pricing'
import { createClient } from '@/lib/supabase/client'

export type EstimateView = 'lines' | 'takeoff' | 'summary' | 'proposal' | 'rfis'

export const readOnlyOf = (d: EstimateData) => !d.isCurrent || !!d.version.locked_at

export function useEstimateEditor(id: string, versionId: string | undefined, view: EstimateView): {
  key: QueryKey
  mutationKey: QueryKey
  load: UseQueryResult<EstimateData>
  data: EstimateData | undefined
  edit: (e: EstimateEdit) => void
  totals: EstimateTotals | undefined
  readOnly: boolean
  live: Live
} {
  const queryClient = useQueryClient()
  const key = estimateKey(id, versionId)
  const mutationKey = useMemo(() => ['estimate-edit', id], [id])
  // Other people's marks show up while the Takeoff tab is open on an editable version: the version is re-read on a timer.
  const load = useQuery({
    queryKey: key,
    queryFn: () => fetchEstimateData(createClient(), id, versionId),
    refetchInterval: (q) => (view === 'takeoff' && q.state.data && !readOnlyOf(q.state.data) ? 15_000 : false),
  })
  const [own] = useState(() => new OwnWrites())
  const data = useOptimisticData<EstimateData, EstimateEdit>(key, mutationKey, applyEdit)
  const options = optimisticMutationOptions<EstimateData, EstimateEdit>({
    queryClient,
    queryKey: key,
    mutationKey,
    apply: applyEdit,
    mutationFn: async (e) => {
      const d = queryClient.getQueryData<EstimateData>(key)!
      const w = own.add(ownWrite(d, e)) // so its echo from Realtime is known for one's own
      try {
        await saveEdit(createClient(), d, e)
      } catch (err) {
        own.remove(w)
        throw err
      }
    },
    errorMessage: (_e, error) =>
      error instanceof VersionLockedError ? 'This version is locked — use Revise to change it' : 'Couldn’t save — your change was undone',
    cancelFetchOnSuccess: (e) => e.type.startsWith('mark.') || e.type.startsWith('sheet.'),
  })
  const { mutate } = useMutation({
    ...options,
    onSuccess: async (data, e, ...rest) => {
      await options.onSuccess?.(data, e, ...rest)
      // The joined customer and site (Proposal preview) come from the load, so reload them after a change.
      if (e.type === 'estimate.update' && ('customer_id' in e.patch || 'property_id' in e.patch)) {
        queryClient.invalidateQueries({ queryKey: ['estimate', id] })
      }
    },
    onError: (error, ...rest) => {
      options.onError?.(error, ...rest)
      // Locked elsewhere: refetch so the banner shows and the grids turn read-only.
      if (error instanceof VersionLockedError) queryClient.invalidateQueries({ queryKey: ['estimate', id] })
    },
  })
  const edit = useCallback((e: EstimateEdit) => mutate(e), [mutate])

  // Every number on screen comes from here, recomputed on each edit.
  const totals = useMemo(() => {
    if (!data) return undefined
    const { sections, settings } = toPricingInput(data)
    return priceEstimate(sections, settings)
  }, [data])

  const readOnly = !data || readOnlyOf(data)
  const live = useEstimateLive({ id, key, mutationKey, own, versionId: data?.version.id })

  return { key, mutationKey, load, data, edit, totals, readOnly, live }
}
