'use client'

// Office → Vault → Review notes: site and Jobber notes that look like they hold a password, code or login. Nothing
// changes without a click: Move to vault (the ticked lines become a login and leave the note) or Not a password.
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { cn } from 'cn'
import { KeyRound } from 'lucide-react'
import Link from 'next/link'
import { useId, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { ROW_EDGE } from '@/components/ui/status-chip'
import { CARD_ROWS, EmptyState, PageHead, StudioCard, StudioPage } from '@/components/ui/studio-page'
import { Input } from '@/components/ui/input'
import { Locked, useUnlock, vaultPost } from '@/components/vault/site-logins'
import { LOGIN_KINDS, VAULT_NOT_READY, type FlaggedNote, type LoginKind } from '@/lib/vault'

const notesKey = ['vault-notes']
const field = 'h-11 text-base md:text-base'
const select = 'h-11 w-full rounded-md border bg-background px-2 text-base'

export default function VaultPage() {
  const { run, dialog, status } = useUnlock()
  // The notes show passwords as they stand, so loading them needs the check and is logged (no refetch on focus).
  const notes = useQuery({
    queryKey: notesKey, enabled: status.data?.ready === true, retry: false, refetchOnWindowFocus: false,
    queryFn: async () => {
      const r = await fetch('/api/vault/notes', { cache: 'no-store' })
      const j = await r.json().catch(() => ({}))
      if (r.status === 401 && j.locked) throw new Locked()
      if (!r.ok) throw new Error(j.message ?? 'Could not load the notes.')
      return j.notes as FlaggedNote[]
    },
  })
  const showNotes = () => run(async () => {
    const r = await notes.refetch()
    if (r.error instanceof Locked) throw new Locked()
  }).catch((e: Error) => void toast.error(e.message))

  const empty = (text: React.ReactNode, action?: React.ReactNode) => <EmptyState icon={<KeyRound />} action={action}>{text}</EmptyState>
  return (
    <StudioPage>
      <PageHead eyebrow="Vault" title="Review notes" meta={
        <p className="max-w-3xl max-sm:text-base">
          Site and Jobber notes that look like they hold a password, code or login. Move each into the vault or mark it as not a password.
          Logins themselves are on each site&apos;s Logins tab; activity is in <Link className="inline-flex items-center underline max-lg:min-h-11 pointer-coarse:min-h-11" href="/settings?tab=vault">Settings → Vault</Link>.
        </p>
      } />
      <StudioCard title="Notes that look like passwords" count={notes.data?.length} className="max-w-3xl">
        {status.data && !status.data.ready ? empty(`${VAULT_NOT_READY}.`)
          : notes.error instanceof Locked ? empty('These notes may hold passwords, so check it’s you first. Every look is logged.',
            <Button className="h-11 text-base" onClick={showNotes}>Show notes to review</Button>)
            : notes.isError ? empty(notes.error.message)
              : !notes.data ? empty('Loading…')
                : notes.data.length === 0 ? empty('No notes to review.')
                  : (
                    <ul className={CARD_ROWS}>
                      {notes.data.map((n) => <NoteCard key={`${n.kind}:${n.id}:${n.body.length}`} note={n} run={run} />)}
                    </ul>
                  )}
      </StudioCard>
      {dialog}
    </StudioPage>
  )
}

function NoteCard({ note, run }: { note: FlaggedNote; run: (fn: () => Promise<void>) => Promise<void> }) {
  const uid = useId()
  const queryClient = useQueryClient()
  const lines = note.body.split('\n')
  const [ticked, setTicked] = useState(() => new Set(note.lines))
  const [f, setF] = useState({ kind: note.guess.kind as LoginKind, name: note.guess.name, username: note.guess.username, secret: note.guess.secret,
    propertyId: note.propertyId ?? (note.sites.length === 1 ? note.sites[0].id : '') })
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((o) => ({ ...o, [k]: v }))
  const done = () => queryClient.invalidateQueries({ queryKey: notesKey })

  async function dismiss() {
    setBusy(true)
    const r = await vaultPost('/api/vault/notes', { action: 'dismiss', noteKind: note.kind, id: note.id })
    setBusy(false)
    if (!r.ok) return setProblem(r.message ?? 'Not saved. Try again.')
    toast.success('Marked not a password')
    void done()
  }

  async function move(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setProblem('')
    await run(async () => {
      const r = await vaultPost('/api/vault/notes', {
        action: 'move', noteKind: note.kind, id: note.id, lines: [...ticked], ...f,
      })
      if (r.locked) throw new Locked()
      if (!r.ok) { setProblem(r.message ?? 'Not moved. Try again.'); return }
      toast.success(r.jobber ? 'Moved to the vault. Also remove it from the note in Jobber, or the next import brings it back.' : 'Moved to the vault')
      void done()
    }).catch(() => setProblem('Not moved. Try again.'))
    setBusy(false)
  }

  return (
    <li aria-label={`Note at ${note.site}`} className={cn(ROW_EDGE.prog, 'flex min-w-0 flex-col gap-3 py-3.5 pr-4 pl-[18px]')}>
      <p className="text-ink-muted">
        {note.kind === 'jobber' ? `Jobber note${note.jobNumber ? ` · job #${note.jobNumber}` : ''}` : 'Site note'} · {note.site}
        {note.author && ` · ${note.author}`} · {new Date(note.createdAt).toLocaleDateString('en-US', { timeZone: 'America/Phoenix' })}
      </p>
      <fieldset className="flex min-w-0 flex-col gap-1">
        <legend className="mb-1 font-medium">Lines to move</legend>
        {lines.map((line, i) => (
          <label key={i} className="flex min-h-11 min-w-0 items-center gap-3">
            <input type="checkbox" className="size-5 shrink-0" checked={ticked.has(i)} disabled={!line.trim()}
              onChange={(e) => setTicked((t) => { const n = new Set(t); if (e.target.checked) n.add(i); else n.delete(i); return n })} />
            <span className="min-w-0 break-words">{line || ' '}</span>
          </label>
        ))}
      </fieldset>
      <form onSubmit={move} className="grid min-w-0 gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-1">
          <label htmlFor={`${uid}kind`} className="font-medium">Type</label>
          <select id={`${uid}kind`} className={select} value={f.kind} onChange={(e) => set('kind', e.target.value as LoginKind)}>
            {LOGIN_KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
          </select>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={`${uid}name`} className="font-medium">Name</label>
          <Input id={`${uid}name`} className={field} value={f.name} onChange={(e) => set('name', e.target.value)} autoComplete="off" />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={`${uid}user`} className="font-medium">Username</label>
          <Input id={`${uid}user`} className={field} value={f.username} onChange={(e) => set('username', e.target.value)} autoComplete="off" />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={`${uid}secret`} className="font-medium">Password or code</label>
          <Input id={`${uid}secret`} className={`${field} font-mono`} value={f.secret} onChange={(e) => set('secret', e.target.value)} autoComplete="off" />
        </div>
        {!note.propertyId && (
          <div className="flex flex-col gap-1 sm:col-span-2">
            <label htmlFor={`${uid}site`} className="font-medium">Site</label>
            <select id={`${uid}site`} className={select} value={f.propertyId} onChange={(e) => set('propertyId', e.target.value)}>
              <option value="">Pick the site</option>
              {note.sites.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
            </select>
          </div>
        )}
        {problem && <p role="alert" className="text-destructive sm:col-span-2">{problem}</p>}
        <div className="flex flex-wrap gap-2 sm:col-span-2">
          <Button type="submit" className="h-11 text-base" disabled={busy || ticked.size === 0}>Move to vault</Button>
          <Button type="button" variant="outline" className="h-11 text-base" disabled={busy} onClick={dismiss}>Not a password</Button>
        </div>
      </form>
    </li>
  )
}
