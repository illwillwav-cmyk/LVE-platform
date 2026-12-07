'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useRouter } from 'next/navigation'
import { useId, useState } from 'react'
import { toast } from 'sonner'
import { createRfi } from '@/app/(app)/rfis/actions'
import { LoadError } from '@/components/load-error'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { dropRfiPin, planPinsKey } from '@/lib/plans'
import { fetchRfiList, rfiListKey, rfiStatusLabel } from '@/lib/rfi-queries'
import { createClient } from '@/lib/supabase/client'
import type { DropAt } from './plans-view'

// Office only, so it is imported by the office job page alone (the field apps never load RFIs): pin an RFI of the job or
// of its estimate, or start a new one on the job, pin it, and open it to write.
export function DropRfi({ at, jobId, estimateId, onClose }: { at: DropAt; jobId: string; estimateId: string | null; onClose: () => void }) {
  const uid = useId()
  const router = useRouter()
  const queryClient = useQueryClient()
  const list = useQuery({ queryKey: rfiListKey(estimateId, jobId), queryFn: () => fetchRfiList(createClient(), { estimateId, jobId }) })
  const [picked, setPicked] = useState('')
  const where = { jobId, sheetId: at.sheet.id, x: at.x, y: at.y }
  const save = useMutation({
    mutationFn: async (fresh: boolean) => {
      if (!fresh) return { id: await dropRfiPin(createClient(), where, picked), rfi: picked, fresh }
      const made = await createRfi({ jobId })
      if (!made.ok) throw new Error(made.message)
      return { id: await dropRfiPin(createClient(), where, made.id), rfi: made.id, fresh }
    },
    onSuccess: ({ rfi, fresh }) => {
      void queryClient.invalidateQueries({ queryKey: planPinsKey(jobId) })
      void queryClient.invalidateQueries({ queryKey: ['rfis'] })
      toast.success('RFI pinned.')
      onClose()
      if (fresh) router.push(`/rfis/${rfi}`)
    },
  })
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="text-base sm:max-w-md">
        <DialogHeader>
          <DialogTitle>RFI pin</DialogTitle>
          <DialogDescription>The field sees its number, subject and status, never its contents.</DialogDescription>
        </DialogHeader>
        {list.isError ? <LoadError what="the RFIs" onRetry={() => list.refetch()} /> : (
          <form className="flex flex-col gap-2" onSubmit={(e) => { e.preventDefault(); save.mutate(false) }}>
            <fieldset disabled={save.isPending} className="flex min-w-0 flex-col gap-2">
              <label htmlFor={`${uid}rfi`} className="font-medium">RFI</label>
              <select id={`${uid}rfi`} className="h-11 w-full rounded-md border bg-background px-2.5" value={picked} onChange={(e) => setPicked(e.target.value)}>
                <option value="">{list.data ? (list.data.length ? 'Pick an RFI…' : 'No RFIs on this job yet') : 'Loading…'}</option>
                {list.data?.map((r) => <option key={r.id} value={r.id}>{[r.number, r.subject || 'Untitled', rfiStatusLabel(r)].filter(Boolean).join(' · ')}</option>)}
              </select>
              <div className="flex flex-wrap gap-2 pt-1">
                <Button type="submit" className="h-11 flex-1 text-base" disabled={!picked}>{save.isPending ? 'Saving…' : 'Pin this RFI'}</Button>
                <Button type="button" variant="outline" className="h-11 text-base" onClick={() => save.mutate(true)}>New RFI here</Button>
                <Button type="button" variant="ghost" className="h-11 text-base" onClick={onClose}>Cancel</Button>
              </div>
              {save.error && <p role="alert" className="break-words text-destructive">{save.error.message}</p>}
            </fieldset>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}
