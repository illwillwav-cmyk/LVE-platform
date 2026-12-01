'use client'

import { useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'

export const SHOW_STEP = 100

export function useShowMore<T>(rows: T[], resetKey: string): { shown: T[]; more: ReactNode } {
  const [state, setState] = useState({ key: resetKey, cap: SHOW_STEP })
  const cap = state.key === resetKey ? state.cap : SHOW_STEP
  const shown = rows.slice(0, cap)
  const left = rows.length - shown.length
  const more = left > 0 ? (
    <Button
      type="button"
      variant="outline"
      className="h-11 w-full"
      onClick={() => setState({ key: resetKey, cap: cap + SHOW_STEP })}
    >
      {left < SHOW_STEP ? `Show ${left} more` : `Show ${SHOW_STEP} more (${left} left)`}
    </Button>
  ) : null
  return { shown, more }
}
