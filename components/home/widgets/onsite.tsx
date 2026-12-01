'use client'
// Office home widget: On site now, moved from app/(app)/page.tsx.
import { useQuery } from '@tanstack/react-query'
import { PlaceholderRows } from '@/components/home/widgets/placeholder-rows'
import { LoadError } from '@/components/load-error'
import { onSiteNow, type HomeOpenEntryRow, type HomeProfileRow } from '@/lib/home'
import { fetchAll } from '@/lib/paging'
import { createClient } from '@/lib/supabase/client'

export function OnSiteWidget() {
  const onSiteQuery = useQuery({
    queryKey: ['home', 'office', 'on-site'],
    refetchInterval: 30_000,
    queryFn: async () => {
      const db = createClient()
      const [openEntries, profiles] = await Promise.all([
        fetchAll((from, to) =>
          db
            .from('time_entries')
            .select('id, job_id, user_id, started_at, ended_at, job:jobs(id, job_number, phase_no, title, status)')
            .is('ended_at', null)
            .order('started_at')
            .order('id')
            .range(from, to),
        ),
        fetchAll((from, to) =>
          db.from('profiles').select('id, full_name, role').order('full_name').order('id').range(from, to),
        ),
      ])
      return onSiteNow(openEntries as HomeOpenEntryRow[], profiles as HomeProfileRow[], new Date())
    },
  })

  return (
    <section aria-labelledby="onsite-heading" className="flex h-full flex-col gap-2 rounded-lg border p-4">
      <h2 id="onsite-heading" className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
        On site now
      </h2>
      {onSiteQuery.isPending ? (
        <PlaceholderRows count={2} />
      ) : onSiteQuery.isError ? (
        <LoadError what="who is on site" onRetry={() => onSiteQuery.refetch()} />
      ) : onSiteQuery.data.length === 0 ? (
        <p className="text-sm text-muted-foreground">No one checked in right now.</p>
      ) : (
        <ul className="flex flex-col gap-1.5 text-sm">
          {onSiteQuery.data.map((person, i) => (
            <li key={`${person.name}-${i}`} className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="font-medium">{person.name}</span>
              <span className="min-w-0 flex-1 text-muted-foreground break-words">{person.job}</span>
              <span className="text-xs text-muted-foreground">since {person.since}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
