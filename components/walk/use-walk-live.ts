'use client'

// The open walk follows others' saves (Supabase Realtime, as estimate-live does): any change to the walk, its devices,
// photos or people reloads it shortly after. Fields being typed in keep their drafts (live-field), so a reload never
// replaces typing. Offline, the reload waits (queries pause) and the channel catches up when it reconnects.
import { useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import { useReadOnly } from '@/components/view-as/context'
import { jobWalkKey, type JobWalkDetail } from '@/lib/job-walks'
import { createClient } from '@/lib/supabase/client'

export function useWalkLive(walkId: string) {
  const queryClient = useQueryClient()
  // Viewing as someone: the read-only client refuses channels.
  const { readOnly } = useReadOnly()
  useEffect(() => {
    if (readOnly) return
    const db = createClient()
    let timer: ReturnType<typeof setTimeout> | undefined
    const reload = () => {
      clearTimeout(timer)
      timer = setTimeout(() => void queryClient.invalidateQueries({ queryKey: jobWalkKey(walkId) }), 300)
    }
    // Realtime can't filter deletes (they carry only the id): reload when the deleted row is on screen.
    const onDelete = (p: { old: { id?: string } }) => {
      const d = queryClient.getQueryData<JobWalkDetail>(jobWalkKey(walkId))
      if (d && [...d.items, ...d.photos].some((r) => r.id === p.old.id)) reload()
    }
    // A fresh topic per mount: the client hands back a channel of the same name while it is still closing.
    const ch = db.channel(`walk:${walkId}:${crypto.randomUUID()}`)
    ch.on('postgres_changes', { event: '*', schema: 'public', table: 'job_walks', filter: `id=eq.${walkId}` }, reload)
    for (const table of ['job_walk_items', 'job_walk_photos', 'job_walk_assignees']) {
      ch.on('postgres_changes', { event: 'INSERT', schema: 'public', table, filter: `walk_id=eq.${walkId}` }, reload)
      ch.on('postgres_changes', { event: 'UPDATE', schema: 'public', table, filter: `walk_id=eq.${walkId}` }, reload)
    }
    ch.on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'job_walk_items' }, onDelete)
    ch.on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'job_walk_photos' }, onDelete)
    // Someone taken off a walk (the list holds no row ids to match, and removals are rare: reload), or this walk deleted.
    // A person no longer on it, or a deleted walk, then loads as not found.
    ch.on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'job_walk_assignees' }, reload)
    ch.on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'job_walks' }, (p: { old: { id?: string } }) => { if (p.old.id === walkId) reload() })
    let subscribedBefore = false
    ch.subscribe((status) => {
      if (status !== 'SUBSCRIBED') return
      if (subscribedBefore) reload()   // back after a dropped connection: changes made meanwhile were missed
      subscribedBefore = true
    })
    return () => {
      clearTimeout(timer)
      void db.removeChannel(ch)
    }
  }, [queryClient, walkId, readOnly])
}
