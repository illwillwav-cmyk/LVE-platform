import * as React from 'react'
import { cn } from 'cn'

// The Studio phone card: white, 14 px corners, on the grey page.
export function TechCard({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      className={cn('rounded-[14px] border border-line bg-surface px-4 py-3.5 text-ink shadow-card', className)}
      {...props}
    />
  )
}
