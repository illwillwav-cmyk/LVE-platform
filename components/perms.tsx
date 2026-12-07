'use client'

import { createContext, useContext, useMemo } from 'react'
import type { Permission } from '@/lib/permissions'

// What the screens show (the layout's set: your own, or the viewed person's while viewing as). It only hides
// buttons and panels; the database refuses whatever is missed, so a gap shows an error, never a number.
const PermsContext = createContext<ReadonlySet<Permission>>(new Set())

export function PermsProvider({ perms, children }: { perms: readonly Permission[]; children: React.ReactNode }) {
  const set = useMemo(() => new Set(perms), [perms])
  return <PermsContext.Provider value={set}>{children}</PermsContext.Provider>
}

export const usePerms = () => useContext(PermsContext)
export const usePerm = (p: Permission) => useContext(PermsContext).has(p)
