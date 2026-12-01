'use client'

import { useIsMutating, useQueryClient, type QueryKey } from '@tanstack/react-query'
import { useCallback, useEffect, useRef } from 'react'
import { toast } from 'sonner'
import { applyEdit, estimateKey, valueToWrite, type EstimateData } from '@/lib/estimate-data'
import type { EstimateTotals } from '@/lib/pricing'
import { createClient } from '@/lib/supabase/client'

// estimates.value_cents caches the selected sell for lists: written 2 s after saving stops, and on open if stale.
// A failed write is tried again after the next save (saving flips back to false), with one toast until it works.
export function useValueCache(a: {
  id: string
  versionId: string | undefined
  data: EstimateData | undefined
  totals: EstimateTotals | undefined
  readOnly: boolean
  mutationKey: QueryKey
}): void {
  const { id, versionId, data, totals, readOnly, mutationKey } = a
  const queryClient = useQueryClient()
  const saving = useIsMutating({ mutationKey }) > 0
  const due = valueToWrite({ readOnly, saving, sell: totals?.selected.sellCents, cached: data?.estimate.value_cents })
  const valueWriteFailed = useRef(false)
  const writeValue = useCallback(async (sell: number) => {
    const { data: rows, error } = await createClient().from('estimates').update({ value_cents: sell }).eq('id', id).select('id')
    if (error || !rows.length) {
      if (!valueWriteFailed.current) toast.error('Could not update the estimate’s value in the list')
      valueWriteFailed.current = true
      return
    }
    valueWriteFailed.current = false
    queryClient.setQueryData<EstimateData>(estimateKey(id), (d) => d && applyEdit(d, { type: 'estimate.update', patch: { value_cents: sell } }))
    queryClient.invalidateQueries({ queryKey: ['estimates'] })
  }, [id, queryClient])
  // The write that is due now, if any; leaving the editor or hiding the page sends it at once instead of dropping it.
  const dueRef = useRef<number | null>(null)
  useEffect(() => {
    dueRef.current = due
    if (due === null) return
    const t = setTimeout(() => {
      dueRef.current = null
      writeValue(due)
    }, 2000)
    return () => clearTimeout(t)
  }, [due, writeValue])
  useEffect(() => {
    const flush = () => {
      const sell = dueRef.current
      dueRef.current = null
      if (sell !== null) writeValue(sell)
    }
    const onHide = () => document.visibilityState === 'hidden' && flush()
    document.addEventListener('visibilitychange', onHide)
    return () => {
      document.removeEventListener('visibilitychange', onHide)
      flush() // leaving the editor, or switching version
    }
  }, [writeValue, versionId])
}
