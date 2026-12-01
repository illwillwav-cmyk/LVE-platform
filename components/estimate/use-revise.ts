'use client'

import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { toast } from 'sonner'
import { blockedByJob, refusal } from '@/components/estimate/accept-dialog'
import { acceptedValueCents, fetchEstimateData, type EstimateData } from '@/lib/estimate-data'
import { projectKey } from '@/lib/project'
import { createClient } from '@/lib/supabase/client'

// Revising an accepted estimate clears its acceptance, so it asks first (ruling R16). So does revising a phase whose
// project has a link out, because that withdraws the project's link (linkOut).
export function useRevise(id: string): {
  startRevise: () => void
  revising: boolean
  confirmRevise: { fresh: EstimateData; linkOut: boolean } | null
  cancel: () => void
  confirm: () => void
  pending: boolean
} {
  const router = useRouter()
  const queryClient = useQueryClient()
  const [confirmRevise, setConfirmRevise] = useState<{ fresh: EstimateData; linkOut: boolean } | null>(null)
  const revise = useMutation({
    mutationFn: async (fresh: EstimateData) => {
      const db = createClient()
      const { error } = await db.rpc('revise_estimate', { p_estimate_id: id })
      if (error) throw error
      // The new draft is a copy of `fresh`'s version, so its value has no alternates. A failed write does not undo
      // the revision: it is reported, and the editor's value cache retries it on the open draft.
      const { data: rows, error: valueError } = await db.from('estimates')
        .update({ value_cents: acceptedValueCents(fresh, []) }).eq('id', id).select('id')
      if (valueError || !rows.length) toast.error('Could not update the estimate’s value in the list')
    },
    onSuccess: async (_, fresh) => {
      const project = fresh.estimate.parent_estimate_id
      await Promise.all([['estimate', id], ['estimates'], ...(project ? [['estimate', project], projectKey(project)] : [])]
        .map((queryKey) => queryClient.invalidateQueries({ queryKey })))
      router.replace(`/estimates/${id}`)
    },
    onError: (error) => toast.error(refusal(error, 'Couldn’t create a new version')),
    onSettled: () => setConfirmRevise(null),
  })
  // Decided on freshly loaded data, not the status on screen. One revise at a time, including the fetch.
  const [checkingRevise, setCheckingRevise] = useState(false)
  const revising = checkingRevise || revise.isPending
  async function startRevise() {
    if (revising) return
    setCheckingRevise(true)
    let fresh: EstimateData
    let linkOut = false
    try {
      fresh = await fetchEstimateData(createClient(), id)
      if (fresh.estimate.status === 'accepted' && (await blockedByJob(id))) return
      const project = fresh.estimate.parent_estimate_id
      if (project) {
        const { data: p, error } = await createClient().from('estimates').select('status').eq('id', project).single()
        if (error) throw error
        linkOut = p.status === 'sent' || p.status === 'viewed'
      }
    } catch {
      return toast.error('Couldn’t load the estimate')
    } finally {
      setCheckingRevise(false)
    }
    if (fresh.estimate.status === 'accepted' || linkOut) setConfirmRevise({ fresh, linkOut })
    else revise.mutate(fresh)
  }

  return {
    startRevise,
    revising,
    confirmRevise,
    cancel: () => setConfirmRevise(null),
    confirm: () => { if (confirmRevise) revise.mutate(confirmRevise.fresh) },
    pending: revise.isPending,
  }
}
