'use client'

import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useId, useState } from 'react'
import { CrewTextWarning } from '@/components/crew-text-warning'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Textarea } from '@/components/ui/textarea'
import { reportRoadblock, roadblocksKey } from '@/lib/roadblocks'
import { createClient } from '@/lib/supabase/client'
import type { Task } from '@/lib/tasks'

// The leads' "What's blocking it?": every move to Blocked on the list, the board and the task dialog lands here, and
// the task is Blocked only by the roadblock this saves. Mounted while open: the id is made once, so Block task after a
// timeout retries the same roadblock.
export function BlockDialog({ task, onClose }: { task: Pick<Task, 'id' | 'job_id' | 'title'>; onClose: (blocked: boolean) => void }) {
  const uid = useId()
  const queryClient = useQueryClient()
  const [id] = useState(() => crypto.randomUUID())
  const [reason, setReason] = useState('')
  const block = useMutation({
    mutationFn: async () => {
      // no photo, so no user id is needed for a photo's folder
      const r = await reportRoadblock(createClient(), '', { id, jobId: task.job_id, taskId: task.id, reason, materialRequestId: null, photos: [] })
      if (!r.ok) throw new Error(r.message)
    },
    onSuccess: async () => {
      void queryClient.invalidateQueries({ queryKey: roadblocksKey })
      void queryClient.invalidateQueries({ queryKey: ['field'] })
      await queryClient.invalidateQueries({ queryKey: ['tasks'] })   // the card is Blocked, with its reason, before the dialog goes
      onClose(true)
    },
  })
  return (
    <Dialog open onOpenChange={(open) => !open && !block.isPending && onClose(false)}>
      <DialogContent className="text-base sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="break-words">What’s blocking “{task.title}”?</DialogTitle>
        </DialogHeader>
        <form className="flex flex-col gap-2" onSubmit={(e) => { e.preventDefault(); block.mutate() }}>
          <fieldset disabled={block.isPending} className="flex min-w-0 flex-col gap-2">
            <label htmlFor={`${uid}why`} className="font-medium">What’s blocking it?</label>
            <Textarea id={`${uid}why`} autoFocus value={reason} onChange={(e) => setReason(e.target.value)} aria-describedby={`${uid}hint`} className="md:text-base" />
            <p id={`${uid}hint`} className="text-muted-foreground">Visible to the crew</p>
            <CrewTextWarning text={reason} />
            <div className="flex gap-2">
              <Button type="submit" className="h-11 flex-1 text-base" disabled={!reason.trim()}>{block.isPending ? 'Saving…' : 'Block task'}</Button>
              <Button type="button" variant="outline" className="h-11 px-4 text-base" onClick={() => onClose(false)}>Cancel</Button>
            </div>
            {block.isError && <p role="alert" className="break-words text-destructive">{block.error.message}</p>}
          </fieldset>
        </form>
      </DialogContent>
    </Dialog>
  )
}
