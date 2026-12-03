'use client'

// Crew-safe: check-out's "Devices today": what was recorded on this job today, what the prints still expect, and Add
// device (the same wizard). Nothing here blocks check-out.
import { useQuery } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { useState } from 'react'
import { DeviceWizard } from '@/components/tech/devices/device-wizard'
import { LoadError } from '@/components/load-error'
import { Button } from '@/components/ui/button'
import { expectedLeft } from '@/lib/device-wizard'
import { deviceKeys, expectedDevices, fetchJobDevices } from '@/lib/devices'
import { createClient } from '@/lib/supabase/client'
import { localToday } from '@/lib/tech'

export function SlideDevices({ jobId, propertyId, userId }: { jobId: string; propertyId: string | null; userId: string }) {
  const [adding, setAdding] = useState(false)
  const load = useQuery({
    queryKey: deviceKeys.job(jobId), enabled: !!propertyId,
    queryFn: () => fetchJobDevices(createClient(), jobId, propertyId!),
  })
  if (!propertyId) return <p className="text-muted-foreground">This job has no site, so there are no devices to record. Tap Next.</p>
  if (!load.data) return load.isError ? <LoadError phone what="the devices" onRetry={() => load.refetch()} /> : <p className="text-muted-foreground">Loading…</p>

  const today = localToday()
  const mine = load.data.devices.filter((d) => d.job_id === jobId && d.status === 'active' && d.installed_on === today)
  const left = expectedLeft(expectedDevices(load.data.materials, load.data.slots, load.data.devices, jobId).groups)
  return (
    <div className="flex flex-col gap-4 text-base">
      <h3 className="text-lg font-semibold">Devices today</h3>
      {mine.length === 0 ? <p className="text-muted-foreground">No devices recorded on this job today.</p> : (
        <ul aria-label="Devices recorded today" className="flex flex-col divide-y rounded-xl border">
          {mine.map((d) => (
            <li key={d.id} className="px-3 py-2">
              <span className="block font-medium break-words">{d.label || 'No label'} · {d.location}</span>
              <span className="block break-words text-muted-foreground">{[d.ip, d.serial && `…${d.serial.slice(-4)}`].filter(Boolean).join(' · ')}</span>
            </li>
          ))}
        </ul>
      )}
      {left ? <p>Expected left: {left}</p> : null}
      <Button type="button" variant="outline" className="h-12 w-full gap-1.5 text-base" onClick={() => setAdding(true)}>
        <Plus className="size-5" aria-hidden />
        Add device
      </Button>
      <p className="text-muted-foreground">Nothing to add? Tap Next.</p>
      {adding ? (
        <DeviceWizard open onClose={() => setAdding(false)} jobId={jobId} propertyId={propertyId} userId={userId} data={load.data} />
      ) : null}
    </div>
  )
}
