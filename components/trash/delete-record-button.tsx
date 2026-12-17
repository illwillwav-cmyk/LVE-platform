'use client'
// Office only: the Delete button on a record's page. It moves the record to the Trash, goes back to its list, and offers
// Undo; the database's refusal ("still has 2 jobs. Delete those first.") shows as is.
import { useQueryClient } from '@tanstack/react-query'
import { Trash2 } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { createClient } from '@/lib/supabase/client'
import { confirmText, restoreRecord, TRASH_KINDS, trashRecord, type TrashKind } from '@/lib/trash'

export function DeleteRecordButton({ kind, id, name, inJobber = false, backTo, className }: {
  kind: TrashKind; id: string; name: string; inJobber?: boolean; backTo?: string; className?: string
}) {
  const router = useRouter()
  const queryClient = useQueryClient()
  const [busy, setBusy] = useState(false)

  const onDelete = async () => {
    if (!window.confirm(confirmText(kind, name, inJobber))) return
    setBusy(true)
    try {
      await trashRecord(createClient(), kind, id)
    } catch (e) {
      setBusy(false)
      toast.error((e as Error).message)
      return
    }
    router.push(backTo ?? TRASH_KINDS[kind].list)
    void queryClient.invalidateQueries()
    toast('Moved to Trash', {
      duration: 8000,
      action: { label: 'Undo', onClick: () => void restoreRecord(createClient(), kind, id)
        .then(() => { void queryClient.invalidateQueries(); toast('Restored') }, (e: Error) => toast.error(e.message)) },
    })
  }

  return (
    <Button variant="outline" size="sm" className={`text-status-block-ink max-md:min-h-11 ${className ?? ''}`} disabled={busy} onClick={onDelete}>
      <Trash2 aria-hidden />Delete
    </Button>
  )
}
