import { useSyncExternalStore } from 'react'

// A media query as React state. The server and first paint assume a wide, mouse-driven screen.
const useMedia = (query: string) => useSyncExternalStore(
  (cb) => {
    const m = matchMedia(query)
    m.addEventListener('change', cb)
    return () => m.removeEventListener('change', cb)
  },
  () => matchMedia(query).matches,
  () => false,
)

// Below Tailwind's `md` breakpoint (768 px).
export const useIsPhone = () => useMedia('(max-width: 767px)')
// A finger, not a mouse: tap targets need 44 px.
export const useIsCoarse = () => useMedia('(pointer: coarse)')
