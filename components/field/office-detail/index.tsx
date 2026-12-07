'use client'

// Office only. Loaded by the field job page with React.lazy for office users only, so no supervisor or tech browser
// loads it (lib/field-wall.test.ts). Its queries ('office-detail', …) are never kept on the phone.
import { useQuery } from '@tanstack/react-query'
import { useState, useSyncExternalStore } from 'react'
import { fetchFieldJob, fieldJobKey } from '@/lib/jobs'
import { createClient } from '@/lib/supabase/client'
import { OfficeBudget } from './budget'
import { OfficeEstimateRfis } from './estimate-rfis'
import { OfficeMaterials } from './materials'
import { OfficeSite } from './site'

const wideQuery = '(min-width: 640px)'
const subscribe = (cb: () => void) => {
  const m = matchMedia(wideQuery)
  m.addEventListener('change', cb)
  return () => m.removeEventListener('change', cb)
}

export function OfficeDetail({ jobId }: { jobId: string }) {
  // The page's own read of the job (same key), for the ids the blocks need.
  const { data } = useQuery({ queryKey: fieldJobKey(jobId), queryFn: () => fetchFieldJob(createClient(), jobId) })
  // Closed on phones, open from 640 px until toggled; the blocks load only once it is open. The server assumes a phone.
  const wide = useSyncExternalStore(subscribe, () => matchMedia(wideQuery).matches, () => false)
  const [toggled, setOpen] = useState<boolean | null>(null)
  const open = toggled ?? wide
  return (
    <details open={open} onToggle={(e) => setOpen(e.currentTarget.open)} className="mt-6 rounded-lg border p-3 text-base">
      <summary className="flex min-h-11 cursor-pointer items-center text-lg font-semibold">Office detail</summary>
      {open && data && (
        <div className="mt-2 flex flex-col gap-4">
          <OfficeBudget jobId={jobId} />
          <OfficeMaterials jobId={jobId} />
          <OfficeSite job={data.job} />
          <OfficeEstimateRfis job={data.job} />
        </div>
      )}
    </details>
  )
}
