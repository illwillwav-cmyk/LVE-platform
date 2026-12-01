'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { toast } from 'sonner'
import { refusal } from '@/components/estimate/accept-dialog'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { changeOrdersKey } from '@/lib/change-orders'
import { createClient } from '@/lib/supabase/client'

const templatesQuery = {
  queryKey: ['estimates', 'templates'],
  queryFn: async () => {
    const { data, error } = await createClient().from('estimates').select('id, title').eq('is_template', true).order('title')
    if (error) throw error
    return data
  },
}

// Title and an optional template, as in Add phase; the CO takes the job's customer and site.
export function AddChangeOrderDialog({ jobId, onClose }: { jobId: string; onClose: () => void }) {
  const router = useRouter()
  const queryClient = useQueryClient()
  const { data: templates } = useQuery(templatesQuery)
  const [title, setTitle] = useState('')
  const [source, setSource] = useState('')
  const add = useMutation({
    mutationFn: async () => {
      const { data, error } = await createClient().rpc('add_change_order', {
        p_job_id: jobId, p_title: title.trim(), ...(source ? { p_source_estimate_id: source } : {}),
      })
      if (error) throw error
      return data
    },
    onSuccess: (id) => {
      queryClient.invalidateQueries({ queryKey: ['estimates'] })
      queryClient.invalidateQueries({ queryKey: changeOrdersKey(jobId) })
      router.push(`/estimates/${id}`)
    },
    onError: (e) => toast.error(refusal(e, 'Couldn’t add the change order')),
  })
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New change order</DialogTitle>
        </DialogHeader>
        <Input aria-label="Title" placeholder="Title, e.g. Add lobby cameras" value={title} onChange={(e) => setTitle(e.target.value)} />
        <label className="flex items-center gap-2 text-sm">
          Start from template
          <select aria-label="Start from template" className="h-8 min-w-0 flex-1 rounded-md border bg-background px-2" value={source} onChange={(e) => setSource(e.target.value)}>
            <option value="">None (blank estimate)</option>
            {templates?.map((t) => (
              <option key={t.id} value={t.id}>{t.title}</option>
            ))}
          </select>
        </label>
        <DialogFooter>
          <Button disabled={!title.trim() || add.isPending} onClick={() => add.mutate()}>
            New change order
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
