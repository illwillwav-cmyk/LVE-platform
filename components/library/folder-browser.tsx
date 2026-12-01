'use client'

// Catalogue folders (from Category): a tree on desktop, a drill-down list on a phone (below 768 px).
import { ChevronLeft, ChevronRight, Folder } from 'lucide-react'
import { cn } from '@/lib/utils'
import { inFolder, type FolderNode } from '@/lib/folders'

function findNode(nodes: FolderNode[], path: string): FolderNode | undefined {
  for (const n of nodes) {
    if (n.path.toLowerCase() === path.toLowerCase()) return n
    if (inFolder(path, n.path)) return findNode(n.children, path)
  }
}

const parentOf = (path: string) => path.split('/').slice(0, -1).join('/')

export function FolderBrowser({ tree, total, folder, onOpen }: {
  tree: FolderNode[]
  total: number
  folder: string // '' = All items
  onOpen: (path: string) => void
}) {
  const open = folder ? findNode(tree, folder) : undefined
  const here = folder ? open?.children ?? [] : tree
  const row = 'flex min-h-11 w-full items-center gap-2 rounded-md px-2 text-left text-base md:min-h-9 md:text-sm hover:bg-muted'

  const branch = (nodes: FolderNode[], depth: number) => (
    <ul>
      {nodes.map((n) => (
        <li key={n.path}>
          <button type="button" className={cn(row, n.path.toLowerCase() === folder.toLowerCase() && 'bg-muted font-medium')}
            style={{ paddingLeft: `${0.5 + depth * 0.75}rem` }} aria-current={n.path.toLowerCase() === folder.toLowerCase() || undefined}
            onClick={() => onOpen(n.path)}>
            <Folder className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            <span className="min-w-0 flex-1 truncate">{n.name}</span>
            <span className="text-muted-foreground">{n.count}</span>
          </button>
          {/* only the open folder's branch unfolds */}
          {n.children.length > 0 && folder && inFolder(folder, n.path) && branch(n.children, depth + 1)}
        </li>
      ))}
    </ul>
  )

  return (
    <nav aria-label="Folders" className="md:w-56 md:shrink-0">
      <div className="hidden md:block">
        <button type="button" className={cn(row, !folder && 'bg-muted font-medium')} aria-current={!folder || undefined} onClick={() => onOpen('')}>
          <span className="flex-1">All items</span>
          <span className="text-muted-foreground">{total}</span>
        </button>
        {branch(tree, 0)}
      </div>
      <div className="rounded-md border md:hidden">
        {folder && (
          <button type="button" className={cn(row, 'border-b')} onClick={() => onOpen(parentOf(folder))}>
            <ChevronLeft className="size-4 shrink-0" aria-hidden />
            <span className="min-w-0 flex-1 truncate">Up to {parentOf(folder) ? parentOf(folder).split('/').at(-1) : 'All items'}</span>
          </button>
        )}
        <p className="px-2 py-2 text-base font-medium">{folder ? open?.name ?? folder.split('/').at(-1) : 'All items'}</p>
        {here.map((n) => (
          <button key={n.path} type="button" className={row} onClick={() => onOpen(n.path)}>
            <Folder className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            <span className="min-w-0 flex-1 truncate">{n.name}</span>
            <span className="text-muted-foreground">{n.count}</span>
            <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          </button>
        ))}
      </div>
    </nav>
  )
}
