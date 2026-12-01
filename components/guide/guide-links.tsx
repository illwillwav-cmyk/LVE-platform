'use client'

// Leads only (the page shows it to them; row-level security gives anyone else no link): which catalogue items and
// assemblies this guide is linked to. Names only: imports no money module and reads no cost.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { X } from 'lucide-react'
import { useId, useState } from 'react'
import { LoadError } from '@/components/load-error'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { addGuideLink, fetchGuideLinks, guideLinksKey, removeGuideLink, searchLinkTargets, type LinkTarget } from '@/lib/guides'
import { createClient } from '@/lib/supabase/client'

export function GuideLinks({ guideId }: { guideId: string }) {
  const uid = useId()
  const queryClient = useQueryClient()
  const [q, setQ] = useState('')
  const links = useQuery({ queryKey: guideLinksKey(guideId), queryFn: () => fetchGuideLinks(createClient(), guideId) })
  const found = useQuery({ queryKey: ['guides', 'link-targets', q.trim()], queryFn: () => searchLinkTargets(createClient(), q), enabled: !!q.trim() })
  const done = () => queryClient.invalidateQueries({ queryKey: guideLinksKey(guideId) })
  const add = useMutation({ mutationFn: (t: LinkTarget) => addGuideLink(createClient(), guideId, t), onSuccess: () => { setQ(''); return done() } })
  const remove = useMutation({ mutationFn: (id: string) => removeGuideLink(createClient(), id), onSettled: done })
  const linked = new Set(links.data?.map((l) => l.itemId ?? l.assemblyId))
  const failed = add.isError ? { what: 'Not linked', error: add.error, retry: () => add.mutate(add.variables!) }
    : remove.isError ? { what: 'Not removed', error: remove.error, retry: () => remove.mutate(remove.variables!) } : null

  return (
    <section className="mt-6 flex flex-col gap-2">
      <h2 className="text-lg font-semibold">Linked to</h2>
      <p className="text-muted-foreground">A task made from an estimate with one of these shows this guide under How to do this.</p>
      {links.data ? (links.data.length === 0 ? <p className="text-muted-foreground">Not linked to any item or assembly.</p> : (
        <ul className="flex flex-wrap gap-2">
          {links.data.map((l) => (
            <li key={l.id} className="flex min-h-11 items-center gap-1 rounded-full border pl-3">
              <span className="break-words">{l.name}</span>
              <Button variant="ghost" className="size-11 rounded-full" aria-label={`Remove the link to ${l.name}`}
                disabled={remove.isPending} onClick={() => remove.mutate(l.id)}><X /></Button>
            </li>
          ))}
        </ul>
      )) : links.isError ? <LoadError phone what="the links" onRetry={() => links.refetch()} /> : <p className="text-muted-foreground">Loading…</p>}
      <label htmlFor={`${uid}q`} className="font-medium">Link an item or assembly</label>
      <Input id={`${uid}q`} type="search" className="h-11 text-base" placeholder="Name or part number" value={q} onChange={(e) => setQ(e.target.value)} />
      {found.data && (found.data.length === 0 ? <p className="text-muted-foreground">Nothing matches.</p> : (
        <ul className="flex flex-col">
          {found.data.map((t) => (
            <li key={t.itemId ?? t.assemblyId}>
              <Button variant="ghost" className="h-auto min-h-11 w-full justify-start text-left text-base break-words whitespace-normal"
                disabled={add.isPending || linked.has(t.itemId ?? t.assemblyId)} onClick={() => add.mutate(t)}>
                {t.name}{linked.has(t.itemId ?? t.assemblyId) && ' · linked'}
              </Button>
            </li>
          ))}
        </ul>
      ))}
      {found.isError && <LoadError phone what="the catalogue" onRetry={() => found.refetch()} />}
      {failed && (
        <p role="alert" className="flex flex-wrap items-center gap-2 text-destructive">
          <span className="min-w-0 break-words">{failed.what}: {failed.error.message}</span>
          <Button variant="outline" className="h-11 px-4 text-base" onClick={failed.retry}>Retry</Button>
        </p>
      )}
    </section>
  )
}
