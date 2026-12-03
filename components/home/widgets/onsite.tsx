'use client'
// Office home widget: On site now, moved from app/(app)/page.tsx.
import { PlaceholderRows } from '@/components/home/widgets/placeholder-rows'
import { useOfficeHome } from '@/components/home/widgets/use-office-home'
import { LoadError } from '@/components/load-error'
import { onSiteNow } from '@/lib/home'

export function OnSiteWidget() {
  const onSiteQuery = useOfficeHome((d) => onSiteNow(d.openEntries, d.profiles, new Date()))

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
