'use client'

import type { RealtimeChannel, RealtimePostgresChangesPayload } from '@supabase/supabase-js'
import { useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query'
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { EstimateData } from '@/lib/estimate-data'
import { useReadOnly } from '@/components/view-as/context'
import { LIVE_TABLES, mergeChange, OwnWrites, rowKey, type Change, type LiveTable } from '@/lib/estimate-live'
import { createClient } from '@/lib/supabase/client'

// Live estimates (docs/superpowers/specs/2026-12-02-lve-estimate-live-collab-design.md): other people's saves merged
// into the cache as they land, and who else has the estimate open (Presence), with the line they are editing
// (Broadcast: Realtime limits each client to a few Presence updates, so the line can't ride on Presence).

export interface LivePerson { userId: string; name: string; color: string; lineId: string | null }
export interface Live {
  others: LivePerson[]
  updatedBy: Record<string, string> // line id → who changed it while it was being edited here
  setEditing: (lineId: string | null) => void
}

const COLORS = ['#2563eb', '#db2777', '#16a34a', '#ea580c', '#7c3aed', '#0891b2']
export const colorOf = (userId: string) => COLORS[[...userId].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7) % COLORS.length]
export const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('') || '?'
const firstName = (name: string) => name.split(/\s+/)[0] || name

const IDLE_MS = 30_000
const UPDATED_MS = 8_000
const closing = new Map<string, Promise<unknown>>() // channel name → its removal, still under way
type Held = { c: Change; protect: Set<string>; remote: boolean }

const LiveContext = createContext<Live | null>(null)
export const LiveProvider = LiveContext.Provider
export const useLive = () => useContext(LiveContext)

export function useEstimateLive(o: { id: string; key: QueryKey; mutationKey: QueryKey; own: OwnWrites; versionId: string | undefined }): Live {
  const { id, own, versionId } = o
  // The keys are new arrays each render: read through a ref, so the channel is not reopened on every render.
  const keys = useRef(o)
  useLayoutEffect(() => {
    keys.current = o
  })
  const queryClient = useQueryClient()
  // Viewing as someone: the read-only client refuses channels, so no live updates or presence (the page still loads).
  const { readOnly } = useReadOnly()
  const { data: me } = useQuery({
    queryKey: ['live-me'], staleTime: Infinity,
    queryFn: async () => {
      const db = createClient()
      const sub = (await db.auth.getClaims()).data?.claims.sub ?? ''
      const { data } = await db.from('profiles').select('full_name').eq('id', sub).maybeSingle()
      return { id: sub, name: data?.full_name || 'Someone' }
    },
  })
  const [present, setPresent] = useState<{ userId: string; name: string }[]>([])
  const [lineOf, setLineOf] = useState<Record<string, string | null>>({}) // user id → the line they are editing
  const [updatedBy, setUpdatedBy] = useState<Record<string, string>>({})
  const channel = useRef<RealtimeChannel | null>(null)
  const editing = useRef<string | null>(null)
  const held = useRef<Held[]>([])
  const lastEditor = useRef<Record<string, string>>({}) // line id → name of whoever last edited it elsewhere
  const names = useRef<Record<string, string>>({})
  const here = useRef(false) // tracked in Presence (not idle)

  const reload = useCallback(() => {
    // An own save in flight brings the row back itself; reloading under it can wipe the edit off the screen.
    if (!queryClient.isMutating({ mutationKey: keys.current.mutationKey })) void queryClient.invalidateQueries({ queryKey: ['estimate', id] })
  }, [queryClient, id])

  const apply = useCallback((c: Change, protect: Set<string>) => {
    const { key } = keys.current
    const d = queryClient.getQueryData<EstimateData>(key)
    if (!d) return
    const next = mergeChange(d, c, protect)
    if (next === 'reload') reload()
    else if (next !== d) queryClient.setQueryData(key, next)
  }, [queryClient, reload])

  const sendLine = useCallback(() => {
    if (!me || !channel.current) return
    void channel.current.send({ type: 'broadcast', event: 'editing', payload: { userId: me.id, lineId: editing.current } })
  }, [me])

  const join = useCallback(() => {
    if (!me || !channel.current) return
    here.current = true
    void channel.current.track({ name: me.name })
  }, [me])

  useEffect(() => {
    if (readOnly || !me?.id || !versionId) return
    const db = createClient()
    const topic = `estimate:${id}`
    let ch: RealtimeChannel | null = null
    let cancelled = false
    const open = () => {
      const ch = db.channel(topic, { config: { presence: { key: me.id } } })
      channel.current = ch
      const onChange = (p: RealtimePostgresChangesPayload<Record<string, unknown>>) => {
        const c: Change = { table: p.table as LiveTable, eventType: p.eventType, new: p.new as Record<string, unknown>, old: p.old as Record<string, unknown> }
        const { echo, protect } = c.eventType === 'DELETE' ? { echo: false, protect: new Set<string>() } : own.take(rowKey(c.table, c.new))
        // The line being typed into here: its change waits until the editor closes, so the typing is never replaced.
        if (c.table === 'estimate_lines' && c.eventType === 'UPDATE' && c.new.id === editing.current) {
          held.current.push({ c, protect, remote: !echo })
          return
        }
        apply(c, protect)
      }
      const filters: Record<LiveTable, string | null> = {
        estimates: `id=eq.${id}`, estimate_versions: `id=eq.${versionId}`, estimate_sections: `version_id=eq.${versionId}`,
        estimate_lines: `version_id=eq.${versionId}`, estimate_labour_rates: `version_id=eq.${versionId}`, estimate_line_components: null,
      }
      for (const table of LIVE_TABLES) {
        const filter = filters[table]
        if (!filter) {
          ch.on('postgres_changes', { event: '*', schema: 'public', table }, onChange)
          continue
        }
        ch.on('postgres_changes', { event: 'INSERT', schema: 'public', table, filter }, onChange)
        ch.on('postgres_changes', { event: 'UPDATE', schema: 'public', table, filter }, onChange)
        // Realtime cannot filter deletes: each arrives with its id only and is dropped unless it is on screen.
        ch.on('postgres_changes', { event: 'DELETE', schema: 'public', table }, onChange)
      }
      ch.on('presence', { event: 'sync' }, () => {
        const people = Object.entries(ch.presenceState<{ name: string }>())
          .filter(([uid]) => uid !== me.id).map(([uid, metas]) => ({ userId: uid, name: metas[0].name }))
        for (const p of people) names.current[p.userId] = p.name
        setPresent(people)
        setLineOf((m) => Object.fromEntries(Object.entries(m).filter(([uid]) => people.some((p) => p.userId === uid))))
      })
      // Someone new: tell them which line is open here.
      ch.on('presence', { event: 'join' }, ({ key }) => { if (key !== me.id && editing.current) sendLine() })
      ch.on('broadcast', { event: 'editing' }, ({ payload }) => {
        const { userId, lineId } = payload as { userId: string; lineId: string | null }
        if (lineId && names.current[userId]) lastEditor.current[lineId] = names.current[userId]
        setLineOf((m) => ({ ...m, [userId]: lineId }))
      })
      let subscribedBefore = false
      ch.subscribe((status) => {
        if (status !== 'SUBSCRIBED') return
        // Back after a dropped connection: changes made meanwhile were missed, so read the estimate again.
        if (subscribedBefore) {
          own.clear()
          reload()
        }
        subscribedBefore = true
        join()
      })
      return ch
    }
    // The client hands back a channel of the same name while it is still closing (a remount): wait for it to go.
    void (closing.get(topic) ?? Promise.resolve()).then(() => {
      if (!cancelled) ch = open()
    })
    return () => {
      cancelled = true
      channel.current = null
      here.current = false
      setPresent([])
      setLineOf({})
      if (ch) closing.set(topic, db.removeChannel(ch).catch(() => undefined))
    }
  }, [readOnly, id, versionId, me, own, apply, reload, join, sendLine])

  // Gone from the list after 30 s with no pointer or key here; back on the next one.
  useEffect(() => {
    let last = Date.now()
    const active = () => {
      last = Date.now()
      if (!here.current) join()
    }
    const timer = setInterval(() => {
      if (here.current && Date.now() - last > IDLE_MS && channel.current) {
        here.current = false
        void channel.current.untrack()
      }
    }, 5_000)
    window.addEventListener('pointerdown', active)
    window.addEventListener('keydown', active)
    return () => {
      clearInterval(timer)
      window.removeEventListener('pointerdown', active)
      window.removeEventListener('keydown', active)
    }
  }, [join])

  const setEditing = useCallback((lineId: string | null) => {
    const was = editing.current
    if (was === lineId) return
    editing.current = lineId
    sendLine()
    const waiting = held.current
    if (!was || !waiting.length) return
    held.current = []
    for (const h of waiting) apply(h.c, h.protect)
    if (!waiting.some((h) => h.remote)) return
    const name = lastEditor.current[was] ?? 'someone else'
    setUpdatedBy((u) => ({ ...u, [was]: firstName(name) }))
    setTimeout(() => setUpdatedBy(({ [was]: _gone, ...rest }) => (void _gone, rest)), UPDATED_MS)
  }, [apply, sendLine])

  const others = useMemo(() => present.map((p) => ({ ...p, color: colorOf(p.userId), lineId: lineOf[p.userId] ?? null })), [present, lineOf])
  return useMemo(() => ({ others, updatedBy, setEditing }), [others, updatedBy, setEditing])
}

// "Sam is also here", with each person's initials in their colour. Nothing when no one else is in.
export function WhosHere() {
  const live = useLive()
  const others = live?.others ?? []
  if (!others.length) return null
  const names = others.map((p) => firstName(p.name))
  const text = names.length === 1 ? `${names[0]} is also here`
    : names.length === 2 ? `${names[0]} and ${names[1]} are also here`
      : `${names[0]} and ${names.length - 1} others are also here`
  return (
    <div role="status" aria-label="Who's here" className="flex min-w-0 items-center gap-2">
      <span className="flex -space-x-1.5">
        {others.slice(0, 4).map((p) => (
          <span key={p.userId} title={p.name} aria-hidden
            className="flex size-7 items-center justify-center rounded-full border-2 border-background text-xs font-semibold text-white"
            style={{ backgroundColor: p.color }}>
            {initials(p.name)}
          </span>
        ))}
      </span>
      <span className="truncate text-sm text-muted-foreground">{text}</span>
    </div>
  )
}
