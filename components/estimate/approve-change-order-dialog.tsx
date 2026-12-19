'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useRouter } from 'next/navigation'
import { useEffect, useId, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { editScope, loadCurrent, PriceLikeTexts, refresh, refusal } from '@/components/estimate/accept-dialog'
import { EstimateCheckWarnings } from '@/components/estimate/check-warnings'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { fetchProposalSignature, signatureKey, type SignatureRow } from '@/lib/e-signing'
import { approveChangeOrder, changeOrdersKey, CO_METHODS, coLabel, type CoMethod } from '@/lib/change-orders'
import { acceptedValueCents, applyEdit, estimateKey, toPricingInput, type EstimateData, type EstimateEdit } from '@/lib/estimate-data'
import { buildJobPayload, crewTextWarnings, samePayload } from '@/lib/job-baseline'
import { jobFilesKey, uploadJobFile } from '@/lib/job-files'
import { jobKey } from '@/lib/jobs'
import { formatCents } from '@/lib/money'
import { useOptimisticData } from '@/lib/optimistic'
import { priceEstimate } from '@/lib/pricing'
import { createClient } from '@/lib/supabase/client'

// What the customer signed online, as the dialog's starting answers (the way AcceptDialog ticks their extras).
const ONLINE: CoMethod = 'online'
export function signedDefaults(sig: Pick<SignatureRow, 'signer_name' | 'accepted_alternate_ids'> | null | undefined, alternateIds: string[]) {
  if (!sig) return { ids: [] as string[], approvedBy: '', method: '' as CoMethod | '' }
  return { ids: sig.accepted_alternate_ids.filter((id) => alternateIds.includes(id)), approvedBy: sig.signer_name, method: ONLINE }
}

// Signed online is only a choice when the customer did sign this version online.
export const howOptions = (signed: boolean) => CO_METHODS.filter((m) => signed || m.id !== ONLINE)

// The accept dialog's safety, for a change order: read fresh in the editor's save queue, refuse a payload that changed
// while the dialog was open, and record who approved it. Approving appends to the job; it never makes one.
export function ApproveChangeOrderDialog({ estimateId, open, onClose }: { estimateId: string; open: boolean; onClose: () => void }) {
  const queryClient = useQueryClient()
  const router = useRouter()
  const uid = useId()
  const data = useOptimisticData<EstimateData, EstimateEdit>(estimateKey(estimateId), ['estimate-edit', estimateId], applyEdit)
  useEffect(() => {
    if (open) loadCurrent(queryClient, estimateId).catch(() => {}) // a failed load is toasted by the query cache
  }, [open, queryClient, estimateId])
  // null: as signed online (or blank), until changed
  const [pickedIds, setIds] = useState<string[] | null>(null)
  const [typedBy, setApprovedBy] = useState<string | null>(null)
  const [pickedMethod, setMethod] = useState<CoMethod | '' | null>(null)
  const [note, setNote] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const alternates = useMemo(() => {
    if (!data) return []
    const { sections, settings } = toPricingInput(data)
    const priced = priceEstimate(sections, settings).sections
    return [...data.sections].filter((s) => s.is_alternate).sort((a, b) => a.sort_order - b.sort_order)
      .map((s) => ({ id: s.id, name: s.name, sellCents: priced.find((p) => p.id === s.id)!.sellCents }))
  }, [data])
  const versionId = data?.estimate.current_version_id ?? ''
  // only a sent (so locked) version can have been signed; the answers wait for it so they never change under you
  const { data: signature, isLoading: signatureLoading } = useQuery({
    queryKey: signatureKey(versionId), queryFn: () => fetchProposalSignature(createClient(), versionId),
    enabled: open && !!versionId && !!data?.version.locked_at,
  })
  const signed = signedDefaults(signature, alternates.map((a) => a.id))
  const ids = pickedIds ?? signed.ids
  const approvedBy = typedBy ?? signed.approvedBy
  const method = pickedMethod ?? signed.method
  const close = () => {
    setIds(null); setApprovedBy(null); setMethod(null); setNote(''); setFile(null)
    onClose()
  }

  const approve = useMutation({
    scope: editScope(estimateId),
    mutationFn: async ({ shown, chosen, method }: { shown: EstimateData; chosen: string[]; method: CoMethod }) => {
      const db = createClient()
      const fresh = await loadCurrent(queryClient, estimateId)
      const jobId = fresh.estimate.change_order_job_id
      if (!jobId) throw new Error('not a change order')
      const payload = buildJobPayload(fresh, chosen)
      if (!samePayload(payload, buildJobPayload(shown, chosen))) throw new Error('estimate changed')
      await approveChangeOrder(db, { estimateId, alternateIds: chosen, payload, approvedBy: approvedBy.trim(), method, note })
      const label = coLabel(fresh.estimate.change_order_no!)
      if (file) {
        try {
          await uploadJobFile(db, { jobId, kind: 'office', file })
          toast.success(`${label} approved. The signed copy is on the job's Files tab.`)
        } catch {
          toast.error('Approved. The file didn’t upload; add it on the job’s Files tab.', { duration: Infinity })
        }
      } else toast.success(`${label} approved.`)
      return jobId
    },
    onSuccess: async (jobId) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: jobKey(jobId) }),
        queryClient.invalidateQueries({ queryKey: changeOrdersKey(jobId) }),
        queryClient.invalidateQueries({ queryKey: jobFilesKey(jobId) }),
        queryClient.invalidateQueries({ queryKey: estimateKey(estimateId) }),
        queryClient.invalidateQueries({ queryKey: ['estimates'] }),
      ])
      close()
      router.push(`/jobs/${jobId}?tab=change-orders`)
    },
    onError: (error) => toast.error(refusal(error, 'Couldn’t approve the change order')),
    onSettled: () => refresh(queryClient, estimateId),
  })

  return (
    <Dialog open={open} onOpenChange={(o) => !o && close()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Approve change order</DialogTitle>
        </DialogHeader>
        {!data || signatureLoading ? (
          <p className="text-sm text-muted-foreground">Loading…</p>
        ) : (
          <div className="flex flex-col gap-2 text-sm">
            {signature && <p>Signed online by {signature.signer_name}: their choices are filled in. Check them before you approve.</p>}
            {alternates.map((a) => (
              <label key={a.id} className="flex items-center gap-2">
                <input type="checkbox" checked={ids.includes(a.id)}
                  onChange={(e) => setIds(e.target.checked ? [...ids, a.id] : ids.filter((x) => x !== a.id))} />
                <span>{a.name}</span>
                <span className="ml-auto tabular-nums">{formatCents(a.sellCents)}</span>
              </label>
            ))}
            <p className="flex border-t pt-2">
              Change order value (before tax)
              <b className="ml-auto tabular-nums">{formatCents(acceptedValueCents(data, ids))}</b>
            </p>
            <label htmlFor={`${uid}by`} className="font-medium">Approved by</label>
            <Input id={`${uid}by`} required value={approvedBy} placeholder="Who said yes" onChange={(e) => setApprovedBy(e.target.value)} />
            <label htmlFor={`${uid}how`} className="font-medium">How</label>
            <select id={`${uid}how`} required className="h-8 w-full rounded-md border bg-background px-2" value={method}
              onChange={(e) => setMethod(e.target.value as CoMethod | '')}>
              <option value="">Choose how it was approved</option>
              {howOptions(!!signature).map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
            </select>
            <label htmlFor={`${uid}note`} className="font-medium">Note</label>
            <Textarea id={`${uid}note`} value={note} onChange={(e) => setNote(e.target.value)} />
            <label htmlFor={`${uid}file`} className="font-medium">Attach signed copy (optional)</label>
            <input id={`${uid}file`} type="file" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            <p className="text-muted-foreground">Approving locks this version and adds its sections, tasks and material to the job. It can’t be undone.</p>
            <PriceLikeTexts texts={crewTextWarnings(data, ids, '')} />
            <EstimateCheckWarnings data={data} />
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={close}>Cancel</Button>
          <Button disabled={!data || signatureLoading || approve.isPending || !approvedBy.trim() || !method}
            onClick={() => method && data && approve.mutate({ shown: data, chosen: ids, method })}>
            Approve change order
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
