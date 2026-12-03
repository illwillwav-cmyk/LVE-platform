'use client'

// Crew-safe: on a service call about one device, the top of the Devices tab shows that device and its history, so
// the tech walks in knowing what was done before. No billing or warranty word: that is the office's business.
import { useQuery } from '@tanstack/react-query'
import { LoadError } from '@/components/load-error'
import { TechCard } from '@/components/tech/ui/card'
import { formatDay } from '@/lib/closeout'
import type { DeviceEvent } from '@/lib/devices'
import { createClient } from '@/lib/supabase/client'
import { CALL_DEVICE_COLUMNS } from '@/lib/tech'

const KIND_WORDS: Record<DeviceEvent['kind'], string> = {
  serviced: 'Serviced', config_changed: 'Config changed', rma_sent: 'Sent for repair', rma_back: 'Back from repair',
  replaced: 'Replaced', removed: 'Removed', note: 'Note',
}

export function CallDevice({ deviceId }: { deviceId: string }) {
  const load = useQuery({
    queryKey: ['devices', 'call', deviceId],
    queryFn: async () => {
      const db = createClient()
      const [device, events] = await Promise.all([
        db.from('devices').select(CALL_DEVICE_COLUMNS).eq('id', deviceId).maybeSingle(),
        db.from('device_events').select('*').eq('device_id', deviceId).order('happened_on', { ascending: false }).order('created_at', { ascending: false }).limit(20),
      ])
      if (device.error) throw device.error
      if (events.error) throw events.error
      return { device: device.data, events: events.data }
    },
  })
  if (!load.data) return load.isError ? <LoadError phone what="the device" onRetry={() => load.refetch()} /> : null
  const { device: d, events } = load.data
  if (!d) return null
  return (
    <TechCard className="flex flex-col gap-2">
      <h2 className="font-semibold">This call is about</h2>
      <p className="font-medium break-words">{d.label || 'No label'} · {d.location}</p>
      <p className="break-words text-muted-foreground">
        {[[d.manufacturer, d.model].filter(Boolean).join(' '), d.serial && `Serial ${d.serial}`, d.ip].filter(Boolean).join(' · ') || 'No details recorded'}
      </p>
      <h3 className="font-semibold">History</h3>
      <ul className="flex flex-col gap-1">
        {events.map((e) => (
          <li key={e.id} className="break-words">
            <span className="text-muted-foreground">{formatDay(e.happened_on)}</span> {KIND_WORDS[e.kind]}{e.body ? `: ${e.body}` : ''}
          </li>
        ))}
        <li className="break-words"><span className="text-muted-foreground">{formatDay(d.installed_on)}</span> Installed</li>
      </ul>
    </TechCard>
  )
}
