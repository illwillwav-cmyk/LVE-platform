'use client'
// Settings → Trash: what the office deleted, newest first, each with Restore. Nothing here is erased for good.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import Link from 'next/link'
import { useState } from 'react'
import { toast } from 'sonner'
import { LoadError } from '@/components/load-error'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { CARD_ROW, CARD_ROWS, StudioCard } from '@/components/ui/studio-page'
import { createClient } from '@/lib/supabase/client'
import { fetchTrash, recordHref, restoreRecord, TRASH_KINDS, trashKey, type TrashKind, type TrashRow } from '@/lib/trash'

const WHEN = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Phoenix', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })

export function TrashList() {
  const queryClient = useQueryClient()
  const [q, setQ] = useState('')
  const load = useQuery({ queryKey: trashKey, queryFn: () => fetchTrash(createClient()) })
  const restore = useMutation({
    mutationFn: (r: TrashRow) => restoreRecord(createClient(), r.kind as TrashKind, r.record_id),
    onSuccess: (_d, r) => {
      void queryClient.invalidateQueries()
      toast('Restored', { action: { label: 'Open', onClick: () => { window.location.href = recordHref(r.kind as TrashKind, r.record_id) } } })
    },
    onError: (e: Error) => toast.error(e.message),
  })

  if (load.isError) return <LoadError what="the Trash" onRetry={() => load.refetch()} />
  const rows = (load.data ?? []).filter((r) => `${r.label} ${TRASH_KINDS[r.kind as TrashKind]?.noun}`.toLowerCase().includes(q.trim().toLowerCase()))
  return (
    <StudioCard title="Trash" count={load.data?.length}
      actions={<Input type="search" aria-label="Search the Trash" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} className="h-9 w-48 max-sm:h-11 max-sm:w-full max-sm:text-base" />}>
      {!load.data ? <p className="px-4 py-3 text-sm text-ink-muted">Loading…</p>
        : rows.length === 0 ? <p className="px-4 py-3 text-sm text-ink-muted max-sm:text-base">{q ? 'Nothing matches.' : 'The Trash is empty. Deleted estimates, jobs, customers, sites, walks, meeting reports and POs land here.'}</p>
        : (
          <ul className={CARD_ROWS}>
            {rows.map((r) => (
              <li key={`${r.kind}:${r.record_id}`} className={`${CARD_ROW} flex-wrap gap-x-3 gap-y-1`}>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="font-semibold break-words max-sm:text-base">{r.label}</span>
                  <span className="text-sm text-ink-muted max-sm:text-base">
                    {TRASH_KINDS[r.kind as TrashKind]?.noun ?? r.kind} · deleted {WHEN.format(new Date(r.deleted_at))}{r.deleted_by_name ? ` by ${r.deleted_by_name}` : ''}
                  </span>
                </span>
                <Button variant="outline" size="sm" className="max-md:min-h-11" disabled={restore.isPending} onClick={() => restore.mutate(r)}>Restore</Button>
              </li>
            ))}
          </ul>
        )}
      <p className="px-4 py-3 text-xs text-ink-muted max-sm:text-sm">
        Restoring brings back everything that went with it. Something under a deleted customer or estimate comes back once that is restored. <Link className="underline" href="/settings">Settings</Link>
      </p>
    </StudioCard>
  )
}
