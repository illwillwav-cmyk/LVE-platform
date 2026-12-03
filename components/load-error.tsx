import { Button } from '@/components/ui/button'

// Shown instead of an empty screen, so a failed load never reads as "no data".
// `phone` is for the tech's screens: 16px text and a Retry a thumb can hit.
// `saved`: the screen still shows the copy kept on the phone (lib/offline-cache.ts), so say it may be out of date.
export function LoadError({ what, onRetry, phone, saved }: { what: string; onRetry: () => void; phone?: boolean; saved?: boolean }) {
  return (
    <div role="alert" className={`flex items-center gap-3 ${phone ? 'text-base' : 'text-sm'}`}>
      {saved ? `Showing the saved copy: could not refresh ${what}.` : `Could not load ${what}.`}
      <Button size="sm" variant="outline" className={phone ? 'h-11 px-4 text-base' : undefined} onClick={onRetry}>
        Retry
      </Button>
    </div>
  )
}
