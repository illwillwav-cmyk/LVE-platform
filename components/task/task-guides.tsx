'use client'

// The leads' Guides part of a task: the guides on it, Must read, remove, Add a guide, and who on the task has read each.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import Link from 'next/link'
import { useId, useState } from 'react'
import { LoadError } from '@/components/load-error'
import type { TaskProfile } from '@/components/task/assignee-picker'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  addTaskGuide, fetchGuideCards, fetchTaskGuideRows, guideCardsKey, readOf, removeTaskGuide, setMustRead, taskGuidesKey,
} from '@/lib/guides'
import { createClient } from '@/lib/supabase/client'
import type { Task } from '@/lib/tasks'

const day = (at: string) => new Date(at).toLocaleDateString([], { day: 'numeric', month: 'short' })

export function TaskGuides({ task, profiles }: { task: Task; profiles: TaskProfile[] }) {
  const uid = useId()
  const queryClient = useQueryClient()
  const [q, setQ] = useState('')
  const key = taskGuidesKey(task.job_id, task.id)
  const rows = useQuery({ queryKey: [...key, task.assigneeIds], queryFn: () => fetchTaskGuideRows(createClient(), task.job_id, task.assigneeIds, task.id),
    refetchInterval: 15_000 })
  const cards = useQuery({ queryKey: guideCardsKey, queryFn: () => fetchGuideCards(createClient()), enabled: !!q.trim() })
  const settled = () => queryClient.invalidateQueries({ queryKey: key })
  const add = useMutation({ mutationFn: (guideId: string) => addTaskGuide(createClient(), task.id, task.job_id, guideId),
    onSuccess: () => setQ(''), onSettled: settled })
  // The tick shows at once (set in the click itself, so the box never flickers back); after the save, the re-read decides.
  const [ticked, setTicked] = useState<Record<string, boolean>>({})
  const must = useMutation({ mutationFn: ({ guideId, on }: { guideId: string; on: boolean }) => setMustRead(createClient(), task.id, guideId, on),
    onSettled: async (_r, _e, { guideId }) => {
      await settled()
      setTicked((t) => Object.fromEntries(Object.entries(t).filter(([id]) => id !== guideId)))
    } })
  const remove = useMutation({ mutationFn: (guideId: string) => removeTaskGuide(createClient(), task.id, guideId), onSettled: settled })
  const failed = add.isError ? { what: 'Not added', error: add.error, retry: () => add.mutate(add.variables!) }
    : must.isError ? { what: 'Not saved', error: must.error, retry: () => must.mutate(must.variables!) }
    : remove.isError ? { what: 'Not removed', error: remove.error, retry: () => remove.mutate(remove.variables!) } : null

  const on = new Set(rows.data?.links.map((l) => l.guide_id))
  const term = q.trim().toLowerCase()
  const matches = term ? (cards.data ?? []).filter((c) => !on.has(c.guideId) && c.title.toLowerCase().includes(term)).slice(0, 8) : []
  const people = profiles.filter((p) => task.assigneeIds.includes(p.id))

  return (
    <div className="flex flex-col gap-1">
      <span className="text-sm font-medium">Guides</span>
      {rows.data ? (rows.data.links.length === 0 ? <p className="text-sm text-muted-foreground">No guide on this task.</p> : (
        <ul className="flex flex-col gap-2">
          {rows.data.links.map((l) => {
            const live = rows.data.live.find((r) => r.guide_id === l.guide_id)
            return (
              <li key={l.guide_id} className="flex flex-col gap-1 rounded-md border p-2 text-sm">
                <div className="flex flex-wrap items-center gap-x-3">
                  <Link href={`/guides/${l.guide_id}`} className="font-medium break-words underline">{live?.title ?? 'Guide'}</Link>
                  <label className="flex items-center gap-1">
                    <input type="checkbox" checked={ticked[l.guide_id] ?? l.must_read} onChange={(e) => {
                      setTicked((t) => ({ ...t, [l.guide_id]: e.target.checked }))
                      must.mutate({ guideId: l.guide_id, on: e.target.checked })
                    }} />
                    Must read
                  </label>
                  <Button variant="outline" size="sm" disabled={remove.isPending} onClick={() => remove.mutate(l.guide_id)}>Remove</Button>
                </div>
                <ul className="text-muted-foreground">
                  {people.map((p) => {
                    const read = readOf(rows.data.reads, l.guide_id, live?.id ?? null, p.id)
                    const name = p.full_name || 'Unnamed user'
                    return (
                      <li key={p.id}>{!read ? `${name}: not read` : read.revision_id === live?.id ? `${name} read it ${day(read.read_at)}`
                        : `${name} read an older version`}</li>
                    )
                  })}
                </ul>
              </li>
            )
          })}
        </ul>
      )) : rows.isError ? <LoadError what="the task's guides" onRetry={() => rows.refetch()} /> : <p className="text-sm text-muted-foreground">Loading…</p>}
      <label htmlFor={`${uid}add`} className="mt-1 text-sm">Add a guide</label>
      <Input id={`${uid}add`} type="search" placeholder="Search guides by title" value={q} onChange={(e) => setQ(e.target.value)} />
      {term && cards.data && (matches.length === 0 ? <p className="text-sm text-muted-foreground">No published guide matches.</p> : (
        <ul className="flex flex-col">
          {matches.map((c) => (
            <li key={c.guideId}>
              <Button variant="ghost" size="sm" className="w-full justify-start" disabled={add.isPending} onClick={() => add.mutate(c.guideId)}>{c.title}</Button>
            </li>
          ))}
        </ul>
      ))}
      {cards.isError && <LoadError what="the guides" onRetry={() => cards.refetch()} />}
      {failed && (
        <p role="alert" className="flex flex-wrap items-center gap-2 text-sm text-destructive">
          <span className="min-w-0 break-words">{failed.what}: {failed.error.message}</span>
          <Button variant="outline" size="sm" onClick={failed.retry}>Retry</Button>
        </p>
      )}
    </div>
  )
}
