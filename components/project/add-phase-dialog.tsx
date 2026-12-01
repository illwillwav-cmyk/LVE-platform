'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { toast } from 'sonner'
import { refusal } from '@/components/estimate/accept-dialog'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { createClient } from '@/lib/supabase/client'

const templatesQuery = {
  queryKey: ['estimates', 'templates'],
  queryFn: async () => {
    const { data, error } = await createClient().from('estimates').select('id, title').eq('is_template', true).order('title')
    if (error) throw error
    return data
  },
}

// Title and an optional template, as in New estimate; the phase takes the project's customer and site.
export function AddPhaseDialog({ projectId, onClose }: { projectId: string; onClose: () => void }) {
  const router = useRouter()
  const queryClient = useQueryClient()
  const { data: templates } = useQuery(templatesQuery)
  const [title, setTitle] = useState('')
  const [source, setSource] = useState('')
  const add = useMutation({
    mutationFn: async () => {
      const { data, error } = await createClient().rpc('add_phase', {
        p_project_id: projectId, p_title: title.trim(), ...(source ? { p_source_estimate_id: source } : {}),
      })
      if (error) throw error
      return data
    },
    onSuccess: (id) => {
      queryClient.invalidateQueries({ queryKey: ['estimates'] })
      queryClient.invalidateQueries({ queryKey: ['project', projectId] })
      router.push(`/estimates/${id}`)
    },
    onError: (e) => toast.error(refusal(e, 'Couldn’t add the phase')),
  })
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add phase</DialogTitle>
        </DialogHeader>
        <Input aria-label="Title" placeholder="Title" value={title} onChange={(e) => setTitle(e.target.value)} />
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
            Add phase
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
