'use client'
// Office only: a job made from a customer and a site, with no estimate (create_job_from_site).

import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useRouter } from 'next/navigation'
import { useId, useState } from 'react'
import { toast } from 'sonner'
import { CrewTextWarning } from '@/components/crew-text-warning'
import { CustomerPicker } from '@/components/customer-picker'
import { JOBBER_REFUSALS, useJobNumber } from '@/components/estimate/accept-dialog'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { siteKey } from '@/lib/customers'
import { officeHomeKey } from '@/lib/home'
import { createClient } from '@/lib/supabase/client'

type Who = { customerId: string | null; propertyId: string | null }

// The database's refusals in words the office can act on. 'job number is already in use' goes under the box.
const REFUSALS: Record<string, string> = {
  'site does not belong to that customer': 'That site is not this customer’s. Pick the site again.',
  'a job needs a title': 'Give the job a title.',
  ...JOBBER_REFUSALS,
  'no such Jobber job': 'That Jobber job is no longer in LVE. Import Jobber jobs again in Settings.',
}
const refusal = (message: string) => REFUSALS[message]
  ?? (/^job number (belongs to|does not match) Jobber job #\d+$/.test(message) ? `Couldn’t create the job: ${message}.` : 'Couldn’t create the job')

// The "New job" button and its dialog. On a site page the customer and site come filled in.
export function NewJobButton({ customerId = null, propertyId = null }: { customerId?: string | null; propertyId?: string | null }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>New job</Button>
      {open && <NewJobDialog initial={{ customerId, propertyId }} onClose={() => setOpen(false)} />}
    </>
  )
}

function NewJobDialog({ initial, onClose }: { initial: Who; onClose: () => void }) {
  const router = useRouter()
  const queryClient = useQueryClient()
  const uid = useId()
  const [who, setWho] = useState<Who>(initial)
  const [title, setTitle] = useState('')
  const [scope, setScope] = useState('')
  const jobNumber = useJobNumber(true, null, { customerId: who.customerId, propertyId: who.propertyId, onPick: (job) => {
    if (job && !title.trim()) setTitle(job.title)
  } })
  const jobberId = jobNumber.jobberId

  const create = useMutation({
    mutationFn: async (typed: number | null) => {
      const { data, error } = await createClient().rpc('create_job_from_site', {
        p_customer_id: who.customerId!, p_property_id: who.propertyId!, p_title: title.trim(), p_details: scope,
        ...(jobberId ? { p_jobber_job_id: jobberId } : { p_job_number: typed! }),
      })
      if (error) throw error
      return data
    },
    onSuccess: (id) => {
      queryClient.invalidateQueries({ queryKey: ['jobs'] })
      queryClient.invalidateQueries({ queryKey: officeHomeKey })
      if (who.propertyId) queryClient.invalidateQueries({ queryKey: siteKey(who.propertyId) })
      router.push(`/jobs/${id}`)
    },
    // refused: a taken number, or a Jobber refusal, goes under the Job number box (the tried number is only for its words)
    onError: async (error, typed) => {
      if (await jobNumber.refused(error, typed)) return
      toast.error(refusal(error.message))
    },
  })

  function submit() {
    const n = jobNumber.confirmed()
    if (n !== null) create.mutate(jobberId ? null : n)
  }
  const ready = !!who.customerId && !!who.propertyId && !!title.trim() && jobNumber.value !== null

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New job</DialogTitle>
        </DialogHeader>
        <div className="flex flex-col gap-3 text-sm">
          <p className="text-muted-foreground">A job with no estimate: a service call or a small add-on. Add its tasks on the job.</p>
          <CustomerPicker value={who} onChange={(v) => setWho({ customerId: v.customerId, propertyId: v.propertyId })} />
          {jobNumber.picker}
          <div className="flex flex-col gap-1">
            <label htmlFor={uid + 'title'} className="font-medium">Title</label>
            <Input id={uid + 'title'} value={title} onChange={(e) => setTitle(e.target.value)} />
            <CrewTextWarning text={title} />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor={uid + 'scope'} className="font-medium">Scope of work</label>
            <Textarea id={uid + 'scope'} value={scope} onChange={(e) => setScope(e.target.value)} placeholder="What the crew is there to do." />
            <p className="text-xs text-muted-foreground">Visible to the crew. Never put prices here.</p>
            <CrewTextWarning text={scope} />
          </div>
          {jobNumber.field}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={!ready || create.isPending} onClick={submit}>Create job</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
