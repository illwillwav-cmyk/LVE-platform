'use client'
// New service call: the office and supervisors. LVE ticks Warranty from the device's or the install job's warranty
// end (lib/service-calls serviceWarranty); the caller can untick it. Sized for a phone: 44 px controls, 16 px text.

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useRouter } from 'next/navigation'
import { useId, useState } from 'react'
import { toast } from 'sonner'
import { CrewTextWarning } from '@/components/crew-text-warning'
import { CustomerPicker, customersQuery } from '@/components/customer-picker'
import { LoadError } from '@/components/load-error'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { phoenixToday } from '@/lib/az-clock'
import { formatDay } from '@/lib/closeout'
import { jobLabel } from '@/lib/job-common'
import { callSiteKey, createServiceCall, fetchCallSite, serviceCallsKey, serviceWarranty } from '@/lib/service-calls'
import { createClient } from '@/lib/supabase/client'

type Area = 'office' | 'field'
type Who = { customerId: string | null; propertyId: string | null }

export function NewServiceCallButton({ area, customerId = null, propertyId = null, className, defaultOpen = false }: {
  area: Area; customerId?: string | null; propertyId?: string | null; className?: string; defaultOpen?: boolean
}) {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <>
      <Button variant="outline" className={className ?? 'h-11 text-base sm:h-8 sm:text-sm'} onClick={() => setOpen(true)}>New service call</Button>
      {open && <ServiceCallDialog area={area} initial={{ customerId, propertyId }} onClose={() => setOpen(false)} />}
    </>
  )
}

const control = 'h-11 w-full rounded-md border bg-background px-2 text-base'

function ServiceCallDialog({ area, initial, onClose }: { area: Area; initial: Who; onClose: () => void }) {
  const router = useRouter()
  const queryClient = useQueryClient()
  const uid = useId()
  const [who, setWho] = useState<Who>(initial)
  const [deviceId, setDeviceId] = useState('')
  const [title, setTitle] = useState('')
  const [details, setDetails] = useState('')
  const [warrantyChoice, setWarrantyChoice] = useState<boolean | null>(null)   // null: follow LVE's suggestion

  const customers = useQuery(customersQuery)
  const sites = customers.data?.find((c) => c.id === who.customerId)?.properties ?? []
  const site = useQuery({
    queryKey: callSiteKey(who.propertyId ?? ''), enabled: !!who.propertyId,
    queryFn: () => fetchCallSite(createClient(), who.propertyId!),
  })
  const device = site.data?.devices.find((d) => d.id === deviceId) ?? null
  const suggestion = site.data ? serviceWarranty(device, site.data.install_jobs, phoenixToday()) : null
  const warranty = warrantyChoice ?? suggestion?.warranty ?? false
  const warrantyJob = site.data?.install_jobs.find((j) => j.id === suggestion?.jobId)

  const pickSite = (propertyId: string | null) => { setWho((w) => ({ ...w, propertyId })); setDeviceId(''); setWarrantyChoice(null) }

  const create = useMutation({
    mutationFn: () => createServiceCall(createClient(), {
      customerId: who.customerId!, propertyId: who.propertyId!, title, details,
      deviceId: deviceId || null, warranty, warrantyOfJobId: suggestion?.jobId ?? null,
    }),
    onSuccess: (id) => {
      queryClient.invalidateQueries({ queryKey: serviceCallsKey })
      queryClient.invalidateQueries({ queryKey: ['home', 'office'] })   // officeHomeKey; lib/home reaches job costing, which supervisor screens never load
      queryClient.invalidateQueries({ queryKey: ['jobs'] })
      // straight to the visit dialog on the new call
      router.push(area === 'office' ? `/jobs/${id}?tab=plan&visit=new` : `/field/jobs/${id}?visit=new#plan`)
    },
    onError: (e) => toast.error(e.message),
  })
  const ready = !!who.customerId && !!who.propertyId && !!title.trim() && !site.isPending

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>New service call</DialogTitle>
        </DialogHeader>
        {/* the customer search box is 16 px too, so a phone doesn't zoom */}
        <div className="flex flex-col gap-3 text-base [&_input]:text-base">
          <CustomerPicker value={who} site={false} refresh={area === 'office'}
            onChange={(v) => { setWho({ customerId: v.customerId, propertyId: v.propertyId }); setDeviceId(''); setWarrantyChoice(null) }} />
          {who.customerId && (
            <div className="flex flex-col gap-1">
              <label htmlFor={uid + 'site'} className="font-medium">Site</label>
              <select id={uid + 'site'} className={control} value={who.propertyId ?? ''} onChange={(e) => pickSite(e.target.value || null)}>
                <option value="">{sites.length ? 'Choose a site' : 'This customer has no sites'}</option>
                {sites.map((p) => <option key={p.id} value={p.id}>{[p.name, p.street1, p.city].filter(Boolean).join(' · ')}</option>)}
              </select>
            </div>
          )}
          {who.propertyId && site.isError && <LoadError phone what="the site's devices" onRetry={() => site.refetch()} />}
          {who.propertyId && site.data && (
            <div className="flex flex-col gap-1">
              <label htmlFor={uid + 'device'} className="font-medium">Device</label>
              <select id={uid + 'device'} className={control} value={deviceId} onChange={(e) => { setDeviceId(e.target.value); setWarrantyChoice(null) }}>
                <option value="">Not about one device</option>
                {site.data.devices.map((d) => <option key={d.id} value={d.id}>{[d.label, d.location].filter(Boolean).join(' · ')}</option>)}
              </select>
            </div>
          )}
          <div className="flex flex-col gap-1">
            <label htmlFor={uid + 'title'} className="font-medium">What&apos;s wrong</label>
            <Input id={uid + 'title'} className="h-11 text-base" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Camera 4 offline" />
            <CrewTextWarning text={title} />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor={uid + 'details'} className="font-medium">Details</label>
            <Textarea id={uid + 'details'} className="text-base" value={details} onChange={(e) => setDetails(e.target.value)}
              placeholder="Who called, their number, what they see." />
            <p className="text-sm text-muted-foreground">The tech reads this. Never put prices here.</p>
            <CrewTextWarning text={details} />
          </div>
          {suggestion && (
            <div className="flex flex-col gap-1">
              <label className="flex min-h-11 items-center gap-3 font-medium">
                <input type="checkbox" className="size-5" checked={warranty} onChange={(e) => setWarrantyChoice(e.target.checked)} />
                Warranty (no charge)
              </label>
              <p className="text-sm text-muted-foreground">
                {suggestion.ends
                  ? `${suggestion.warranty ? 'Under warranty to' : 'Warranty ended'} ${formatDay(suggestion.ends)}${warrantyJob ? ` (${jobLabel(warrantyJob.job_number, warrantyJob.phase_no)})` : ''}.`
                  : 'No warranty dates for this site or device.'}
              </p>
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" className="h-11 text-base sm:h-9" onClick={onClose}>Cancel</Button>
          <Button className="h-11 text-base sm:h-9" disabled={!ready || create.isPending} onClick={() => create.mutate()}>
            {create.isPending ? 'Saving…' : 'Create service call'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
