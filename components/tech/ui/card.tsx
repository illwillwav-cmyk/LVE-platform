import * as React from 'react'
import { cn } from 'cn'

// White card with hairline border on the light-grey tech surface.
export function TechCard({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      className={cn('rounded-xl border border-border bg-card p-4 text-card-foreground shadow-2xs', className)}
      {...props}
    />
  )
}
