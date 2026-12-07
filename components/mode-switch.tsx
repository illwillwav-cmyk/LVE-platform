'use client'

import { ArrowLeftRight } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useTransition } from 'react'
import { Button } from '@/components/ui/button'
import { setMode } from '@/lib/mode-actions'

/** Office users only (callers decide): flips between the office app and the supervisor field app. iconOnly: the collapsed sidebar. */
export function ModeSwitch({ to, className, iconOnly = false }: { to: 'field' | 'office'; className?: string; iconOnly?: boolean }) {
  const label = to === 'field' ? 'Field mode' : 'Office mode'
  const router = useRouter()
  const [pending, start] = useTransition()
  return (
    <Button
      variant="outline"
      className={`h-11 gap-2 ${iconOnly ? 'w-11 px-0' : ''} ${className ?? ''}`}
      aria-label={iconOnly ? label : undefined}
      title={iconOnly ? label : undefined}
      disabled={pending}
      onClick={() =>
        start(async () => {
          if (!(await setMode(to)).ok) return
          router.push(to === 'field' ? '/field' : '/')
          router.refresh()
        })
      }
    >
      <ArrowLeftRight className="size-4 shrink-0" aria-hidden />
      {!iconOnly && label}
    </Button>
  )
}
