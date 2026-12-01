'use client'

import { useId, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { addPunchItem, closeoutKey } from '@/lib/closeout'
import { createClient } from '@/lib/supabase/client'
import { tasksKey } from '@/lib/tasks'
import { myJobKey } from '@/lib/tech'

// One line: what needs fixing, who fixes it, Add punch item.
export function PunchItemForm({ jobId, crew, onSaved }: { jobId: string; crew: { id: string; full_name: string }[]; onSaved?(): void }) {
  const uid = useId()
  const queryClient = useQueryClient()
  const [title, setTitle] = useState('')
  const [who, setWho] = useState('')
  const add = useMutation({
    mutationFn: () => addPunchItem(createClient(), { jobId, title, assigneeIds: who ? [who] : [] }),
    onSuccess: () => { setTitle(''); setWho(''); onSaved?.() },
    onSettled: () => {
      for (const queryKey of [tasksKey(jobId), closeoutKey(jobId), myJobKey(jobId)]) void queryClient.invalidateQueries({ queryKey })
    },
  })

  return (
    <form className="flex flex-col gap-2" onSubmit={(e) => { e.preventDefault(); add.mutate() }}>
      <div className="flex flex-wrap items-end gap-2">
        <div className="flex min-w-48 flex-1 flex-col gap-1">
          <label htmlFor={`${uid}what`} className="text-base font-medium md:text-sm">What needs fixing</label>
          <Input id={`${uid}what`} required value={title} onChange={(e) => setTitle(e.target.value)} className="h-11 text-base md:h-8 md:text-sm" />
        </div>
        <div className="flex min-w-40 flex-col gap-1">
          <label htmlFor={`${uid}who`} className="text-base font-medium md:text-sm">Who fixes it</label>
          <select id={`${uid}who`} value={who} onChange={(e) => setWho(e.target.value)}
            className="h-11 rounded-md border border-input bg-transparent px-2 text-base md:h-8 md:text-sm">
            <option value="">Nobody yet</option>
            {crew.map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}
          </select>
        </div>
        <Button type="submit" className="h-11 px-4 text-base md:h-8 md:text-sm" disabled={!title.trim() || add.isPending}>
          {add.isPending ? 'Adding…' : 'Add punch item'}
        </Button>
      </div>
      {add.error && <p role="alert" className="break-words text-destructive">{add.error.message}</p>}
    </form>
  )
}
