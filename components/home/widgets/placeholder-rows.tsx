export function PlaceholderRows({ count = 3 }: { count?: number }) {
  return (
    <div className="flex flex-col gap-2" aria-busy="true" aria-label="Loading section">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="h-12 animate-pulse rounded-md bg-sunken" />
      ))}
    </div>
  )
}

// 44 px below 1024 px, phones and tablets (important, to beat globals.css's 40 px touch floor); from 1024 px the usual sizes.
export const CONTROL = 'max-lg:min-h-11! pointer-coarse:min-h-11!'
