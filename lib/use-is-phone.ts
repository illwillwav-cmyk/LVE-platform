import { useSyncExternalStore } from 'react'

// Below Tailwind's `md` breakpoint (768 px). The server and first paint assume a wider screen.
const phone = '(max-width: 767px)'
const subscribe = (cb: () => void) => {
  const m = matchMedia(phone)
  m.addEventListener('change', cb)
  return () => m.removeEventListener('change', cb)
}

export const useIsPhone = () => useSyncExternalStore(subscribe, () => matchMedia(phone).matches, () => false)
