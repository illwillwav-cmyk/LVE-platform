'use client'

import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'
import { deleteRfiTemplate, listRfiTemplates, renameRfiTemplate } from '@/app/(app)/rfis/actions'
import { LoadError } from '@/components/load-error'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { EmptyState, TBL, TBL_CELL, TBL_HEAD } from '@/components/ui/studio-page'
import { phoenixDay } from '@/lib/az-clock'
import { formatDay } from '@/lib/closeout'

// Names and dates only; a template's contents change by starting an RFI from it and saving with Replace.
export function RfiTemplatesTab() {
  const queryClient = useQueryClient()
  const load = useQuery({ queryKey: ['rfi-templates'], queryFn: listRfiTemplates })
  const [renaming, setRenaming] = useState<{ id: string; name: string; problem?: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['rfi-templates'] })

  async function run(fn: () => Promise<{ ok: boolean; message?: string }>, onFail: (m: string) => void) {
    setBusy(true)
    try {
      const r = await fn()
      if (!r.ok) return onFail(r.message ?? 'Something went wrong.')
      await refresh()
      return true
    } catch {
      onFail('Something went wrong. Try again.')
    } finally {
      setBusy(false)
    }
  }

  if (load.isError) return <LoadError what="the RFI templates" onRetry={() => load.refetch()} />
  if (!load.data) return <EmptyState>Loading…</EmptyState>
  if (!load.data.ok) return <EmptyState><span className="text-destructive">{load.data.message}</span></EmptyState>
  const list = load.data.templates
  if (!list.length) return <EmptyState>No RFI templates yet. Open an RFI and use Save as template.</EmptyState>

  return (
    <div className="overflow-x-auto">
    <table className={TBL}>
      <thead>
        <tr><th className={TBL_HEAD}>Name</th><th className={TBL_HEAD}>Created</th><th className={TBL_HEAD} /></tr>
      </thead>
      <tbody>
        {list.map((t) => (
          <tr key={t.id}>
            <td className={`${TBL_CELL} font-medium break-words text-ink`}>
              {renaming?.id === t.id ? (
                <form className="flex flex-col gap-1" onSubmit={async (e) => {
                  e.preventDefault()
                  const ok = await run(() => renameRfiTemplate(t.id, renaming.name), (m) => setRenaming({ ...renaming, problem: m }))
                  if (ok) setRenaming(null)
                }}>
                  <div className="flex gap-2">
                    <Input aria-label={`New name for ${t.name}`} value={renaming.name} maxLength={80} autoFocus aria-invalid={!!renaming.problem}
                      onChange={(e) => setRenaming({ id: t.id, name: e.target.value })} />
                    <Button size="sm" type="submit" disabled={busy || !renaming.name.trim()}>Save</Button>
                    <Button size="sm" type="button" variant="outline" onClick={() => setRenaming(null)}>Cancel</Button>
                  </div>
                  {renaming.problem && <p role="alert" className="text-sm text-destructive">{renaming.problem}</p>}
                </form>
              ) : t.name}
            </td>
            <td className={`${TBL_CELL} whitespace-nowrap text-ink-muted`}>{formatDay(phoenixDay(new Date(t.created_at)))}</td>
            <td className={`${TBL_CELL} whitespace-nowrap text-right`}>
              {renaming?.id !== t.id && (
                <span className="flex justify-end gap-2">
                  <Button size="sm" variant="outline" aria-label={`Rename ${t.name}`} onClick={() => setRenaming({ id: t.id, name: t.name })}>Rename</Button>
                  <Button size="sm" variant="outline" aria-label={`Delete ${t.name}`} disabled={busy}
                    onClick={() => confirm(`Delete the template "${t.name}"?`) && run(() => deleteRfiTemplate(t.id), (m) => toast.error(m))}>Delete</Button>
                </span>
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
    </div>
  )
}
