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
        'fixed inset-x-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom))] z-20 border-t border-line bg-surface/95 px-3 py-2.5 backdrop-blur md:bottom-0 lg:static lg:inset-auto lg:z-auto lg:border-t-0 lg:bg-transparent lg:p-0 lg:backdrop-blur-none',
        className,
      )}
    >
      <div className="mx-auto flex max-w-xl flex-col gap-2 lg:max-w-none">
        {secondary ? <div className="flex items-center gap-2">{secondary}</div> : null}
        <div className="[&>a]:min-h-[52px] [&>a]:w-full [&>a]:rounded-xl [&>a]:text-base [&>a]:font-semibold [&>button]:min-h-[52px] [&>button]:w-full [&>button]:rounded-xl [&>button]:text-base [&>button]:font-semibold">
          {primary}
        </div>
      </div>
    </div>
  )
}
