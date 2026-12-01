export function PlaceholderRows({ count = 3 }: { count?: number }) {
  return (
    <div className="flex flex-col gap-2" aria-busy="true" aria-label="Loading section">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="h-12 animate-pulse rounded-md bg-muted" />
      ))}
    </div>
  )
}

// The frame every new widget sits in, matching On site now and This week.
export const CARD = 'flex h-full flex-col gap-2 rounded-lg border p-4'
export const HEADING = 'text-xs font-semibold uppercase tracking-wider text-muted-foreground'
// 44 px below 768 px (important, to beat globals.css's 40 px touch floor); from 768 px the usual sizes.
export const CONTROL = 'max-md:min-h-11!'
