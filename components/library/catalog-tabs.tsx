'use client'

import { Layers, Package } from 'lucide-react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'

const tabs = [
  { href: '/library/items', label: 'Items', icon: Package },
  { href: '/library/assemblies', label: 'Assemblies', icon: Layers },
] as const

export function CatalogTabs() {
  const pathname = usePathname()

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3">
      <div>
        <h1 className="text-xl font-semibold">Catalog</h1>
        <p className="text-xs text-muted-foreground">Manage parts, pricing, and pre-built assemblies</p>
      </div>
      <div
        role="tablist"
        aria-label="Catalog sections"
        className="inline-flex rounded-lg border bg-muted/60 p-1"
      >
        {tabs.map(({ href, label, icon: Icon }) => {
          const active = pathname.startsWith(href)
          return (
            <Link
              key={href}
              href={href}
              role="tab"
              aria-selected={active}
              className={`inline-flex min-h-9 items-center gap-1.5 rounded-md px-3.5 py-1.5 text-sm font-medium transition-colors ${
                active
                  ? 'bg-background text-primary shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <Icon className="size-4" aria-hidden />
              {label}
            </Link>
          )
        })}
      </div>
    </div>
  )
}
