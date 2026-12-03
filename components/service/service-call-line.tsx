'use client'
// Office: the service call's line in the job header: Service, its billing word, the device and the install job.

import { useQuery } from '@tanstack/react-query'
import Link from 'next/link'
import { Badge } from '@/components/ui/badge'
import type { JobRow } from '@/lib/jobs'
import { jobLabel } from '@/lib/job-common'
import { BILLING_LABELS, type ServiceBilling } from '@/lib/service-calls'
import { createClient } from '@/lib/supabase/client'

export function ServiceCallLine({ job }: { job: Pick<JobRow, 'id' | 'property_id' | 'service_billing' | 'device_id' | 'warranty_of_job_id'> }) {
  const links = useQuery({
    queryKey: ['service-call-line', job.id, job.device_id, job.warranty_of_job_id],
    enabled: !!job.device_id || !!job.warranty_of_job_id,
    queryFn: async () => {
      const db = createClient()
      const [device, of] = await Promise.all([
        job.device_id ? db.from('devices').select('label, location').eq('id', job.device_id).maybeSingle() : { data: null, error: null },
        job.warranty_of_job_id ? db.from('jobs').select('id, job_number, phase_no').eq('id', job.warranty_of_job_id).maybeSingle() : { data: null, error: null },
      ])
      if (device.error) throw device.error
      if (of.error) throw of.error
      return { device: device.data, of: of.data }
    },
  })
  const billing = (job.service_billing ?? 'to_invoice') as ServiceBilling
  const d = links.data?.device
  const of = links.data?.of
  return (
    <>
      <Badge variant="secondary">Service</Badge>
      <Badge variant={billing === 'warranty' || billing === 'no_charge' ? 'default' : 'outline'}>{BILLING_LABELS[billing]}</Badge>
      {d && job.property_id && (
        <Link className="text-sm underline" href={`/sites/${job.property_id}?tab=devices`}>About {[d.label, d.location].filter(Boolean).join(' · ')}</Link>
      )}
      {of && <Link className="text-sm underline" href={`/jobs/${of.id}`}>Warranty for {jobLabel(of.job_number, of.phase_no)}</Link>}
    </>
  )
}
