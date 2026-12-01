'use client'

// The office job page's one line: "Devices: 8 of 12 recorded", linking to the site's Devices tab for this job, and
// Load devices from the prints while the job is active, its estimate has takeoff markers and no active device is
// recorded on a slot or a material line yet (loadSlotsFromPrints refuses the same).
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import Link from 'next/link'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { loadSlotsFromPrints } from '@/lib/device-slots'
import { deviceKeys, expectedDevices, fetchJobDevices } from '@/lib/devices'
import { createClient } from '@/lib/supabase/client'

type Job = { id: string; status: string; property_id: string | null; estimate_id: string | null; baseline_version_id: string | null }

export function JobDevicesLine({ job }: { job: Job }) {
  const queryClient = useQueryClient()
  const { id: jobId, property_id: propertyId, estimate_id: estimateId, baseline_version_id: versionId } = job
  const load = useQuery({
    queryKey: deviceKeys.job(jobId), enabled: !!propertyId,
    queryFn: () => fetchJobDevices(createClient(), jobId, propertyId!),
  })
  const marks = useQuery({
    queryKey: [...deviceKeys.job(jobId), 'takeoff-marks', versionId], enabled: !!propertyId && !!estimateId && !!versionId,
    queryFn: async () => {
      const { count, error } = await createClient().from('takeoff_marks').select('id', { count: 'exact', head: true }).eq('version_id', versionId!)
      if (error) throw error
      return count ?? 0
    },
  })
  const fromPrints = useMutation({
    mutationFn: () => loadSlotsFromPrints(createClient(), { id: jobId, estimate_id: estimateId!, baseline_version_id: versionId!, property_id: propertyId! }),
    onSuccess: (n) => void toast.success(n ? `${n} devices loaded from the prints` : 'No device markers on the prints'),
    onError: (e) => void toast.error(`Could not load devices from the prints: ${e.message}`),
    onSettled: () => queryClient.invalidateQueries({ queryKey: deviceKeys.job(jobId) }),
  })
  if (!propertyId || !load.data) return null
  const { recorded, expected } = expectedDevices(load.data.materials, load.data.slots, load.data.devices, jobId)
  const recordedHere = load.data.devices.some((d) => d.job_id === jobId && d.status === 'active' && (d.slot_id || d.job_material_id))
  const canLoad = job.status === 'active' && (marks.data ?? 0) > 0 && !recordedHere
  if (expected === 0 && !canLoad) return null
  return (
    <span className="flex flex-wrap items-center gap-2 text-sm">
      {expected > 0 && (
        <Link className="underline" href={`/sites/${propertyId}?tab=devices&job=${jobId}`}>
          Devices: {recorded} of {expected} recorded{load.data.slots.length > 0 ? ' · from the prints' : ''}
        </Link>
      )}
      {canLoad && (
        <Button size="sm" variant="outline" disabled={fromPrints.isPending} onClick={() => fromPrints.mutate()}>
          {fromPrints.isPending ? 'Loading…' : 'Load devices from the prints'}
        </Button>
      )}
    </span>
  )
}
