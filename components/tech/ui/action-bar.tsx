'use client'

import * as React from 'react'
import { cn } from 'cn'

// Bottom-pinned action bar above the mobile bottom tab bar; inline on desktop (1024 px+).
export function ActionBar({
  primary,
  secondary,
  className,
}: {
  primary: React.ReactNode
  secondary?: React.ReactNode
  className?: string
}) {
  return (
    <div
      className={cn(
        'fixed inset-x-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom))] z-20 border-t bg-background/95 px-3 py-2.5 backdrop-blur supports-[backdrop-filter]:bg-background/90 md:bottom-0 lg:static lg:inset-auto lg:z-auto lg:border-t-0 lg:bg-transparent lg:p-0 lg:backdrop-blur-none',
        className,
      )}
    >
      <div className="mx-auto flex max-w-xl flex-col gap-2 lg:max-w-none">
        {secondary ? <div className="flex items-center gap-2">{secondary}</div> : null}
        <div className="[&>button]:h-12 [&>button]:w-full [&>button]:text-base [&>a]:h-12 [&>a]:w-full [&>a]:text-base">
          {primary}
        </div>
      </div>
    </div>
  )
}
