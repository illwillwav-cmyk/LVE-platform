'use client'

// The walk's prints follow others' saves the way the rest of the walk does (use-walk-live): a change to a print, a mark
// or a photo of this walk reloads the prints shortly after. Deletes carry only the id, so they reload when it is on screen.
import { useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import { useReadOnly } from '@/components/view-as/context'
import { createClient } from '@/lib/supabase/client'
import { walkPrintsKey, type WalkPrintsData } from '@/lib/walk-prints'

export function useWalkPrintsLive(walkId: string) {
  const queryClient = useQueryClient()
  const { readOnly } = useReadOnly()   // viewing as someone: the read-only client refuses channels
  useEffect(() => {
    if (readOnly) return
    const db = createClient(), key = walkPrintsKey(walkId)
    let timer: ReturnType<typeof setTimeout> | undefined
    const reload = () => {
      clearTimeout(timer)
      timer = setTimeout(() => void queryClient.invalidateQueries({ queryKey: key }), 300)
    }
    const onDelete = (p: { old: { id?: string } }) => {
      const d = queryClient.getQueryData<WalkPrintsData>(key)
      if (d && [...d.prints, ...d.marks, ...d.photos].some((r) => r.id === p.old.id)) reload()
    }
    const ch = db.channel(`walk-prints:${walkId}:${crypto.randomUUID()}`)
    for (const table of ['job_walk_prints', 'job_walk_print_marks', 'job_walk_photos']) {
      ch.on('postgres_changes', { event: 'INSERT', schema: 'public', table, filter: `walk_id=eq.${walkId}` }, reload)
      ch.on('postgres_changes', { event: 'UPDATE', schema: 'public', table, filter: `walk_id=eq.${walkId}` }, reload)
      ch.on('postgres_changes', { event: 'DELETE', schema: 'public', table }, onDelete)
    }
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
