'use client'

// The walk's one visit on the schedule board: day, start, end and who walks it (an estimator or supervisor).
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { phoenixDay, phoenixHhmm, phoenixTime, phoenixToday } from '@/lib/az-clock'
import type { JobWalkRow } from '@/lib/job-walks'
import { profilesQuery } from '@/lib/job-common'
import { createClient } from '@/lib/supabase/client'

const field = 'h-11 text-base sm:h-9 sm:text-sm'
const at = (day: string, hhmm: string) => { const [h, m] = hhmm.split(':').map(Number); return phoenixTime(day, h || 0, m || 0).toISOString() }

export function WalkBooking({ walk, onSaved }: { walk: JobWalkRow; onSaved: () => void }) {
  const queryClient = useQueryClient()
  const { data: profiles } = useQuery(profilesQuery)
  const s = walk.visit_starts_at ? new Date(walk.visit_starts_at) : null
  const e = walk.visit_ends_at ? new Date(walk.visit_ends_at) : null
  const [day, setDay] = useState(s ? phoenixDay(s) : phoenixToday())
  const [start, setStart] = useState(s ? phoenixHhmm(s) : '09:00')
  const [end, setEnd] = useState(e ? phoenixHhmm(e) : '10:00')
  const [who, setWho] = useState(walk.visit_assignee_id ?? '')
  const save = useMutation({
    mutationFn: async (clear: boolean) => {
      const patch = clear ? { visit_starts_at: null, visit_ends_at: null, visit_assignee_id: null }
        : { visit_starts_at: at(day, start), visit_ends_at: at(day, end), visit_assignee_id: who || null }
      const { error } = await createClient().from('job_walks').update(patch).eq('id', walk.id)
      if (error) throw error
    },
    onSuccess: (_d, clear) => {
      queryClient.invalidateQueries({ queryKey: ['schedules'] })
      onSaved()
      toast.success(clear ? 'Taken off the schedule' : 'Walk booked on the schedule')
    },
    onError: () => toast.error('Couldn’t book the walk'),
  })
  const bad = !day || end <= start
  return (
    <section aria-label="On the schedule" className="flex flex-col gap-3 rounded-lg border bg-card p-4">
      <h2 className="font-semibold">On the schedule</h2>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="col-span-2 flex flex-col gap-1 sm:col-span-1"><Label htmlFor="wb-day">Day</Label>
          <Input id="wb-day" type="date" className={field} value={day} onChange={(x) => setDay(x.target.value)} /></div>
        <div className="flex flex-col gap-1"><Label htmlFor="wb-start">Start</Label>
          <Input id="wb-start" type="time" className={field} value={start} onChange={(x) => setStart(x.target.value)} /></div>
        <div className="flex flex-col gap-1"><Label htmlFor="wb-end">End</Label>
          <Input id="wb-end" type="time" className={field} value={end} onChange={(x) => setEnd(x.target.value)} /></div>
        <div className="col-span-2 flex flex-col gap-1 sm:col-span-1"><Label htmlFor="wb-who">Who walks it</Label>
          <select id="wb-who" className={`${field} rounded-md border bg-background px-2`} value={who} onChange={(x) => setWho(x.target.value)}>
            <option value="">Not assigned</option>
            {(profiles ?? []).filter((p) => p.role === 'office' || p.role === 'supervisor').map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}
          </select></div>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button className="h-11 sm:h-9" disabled={bad || save.isPending} onClick={() => save.mutate(false)}>{s ? 'Save booking' : 'Book on schedule'}</Button>
        {s && <Button variant="outline" className="h-11 sm:h-9" disabled={save.isPending} onClick={() => save.mutate(true)}>Take off schedule</Button>}
      </div>
    </section>
  )
}
