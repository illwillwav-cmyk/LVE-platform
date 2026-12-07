'use client'

// Crew-safe: drawn on the tech's Site tab too. A site's logins: the list never holds a password; Reveal asks the
// server (after Face ID / fingerprint in the last 10 minutes) and shows it for 30 seconds from component state only,
// never a query, so it can't reach the offline cache. Toasts and errors never carry a value.
import { platformAuthenticatorIsAvailable, startAuthentication, startRegistration } from '@simplewebauthn/browser'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Copy, Eye, EyeOff, KeyRound } from 'lucide-react'
import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { useReadOnly } from '@/components/view-as/context'
import { createClient } from '@/lib/supabase/client'
import {
  ADD_DEVICE_REFUSED, generatePassword, kindLabel, LOGIN_KINDS, passwordStrength, REVEAL_SECONDS, VAULT_NOT_READY, type LoginKind, type VaultLogin, type VaultStatus,
} from '@/lib/vault'

type Answer = { ok: boolean; status: number; message?: string; locked?: boolean; noPasskey?: boolean } & Record<string, unknown>

export async function vaultPost(url: string, body: unknown, method = 'POST'): Promise<Answer> {
  const r = await fetch(url, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), cache: 'no-store' })
  const j = (await r.json().catch(() => ({}))) as Record<string, unknown>
  return { ...j, ok: r.ok, status: r.status }
}
async function vaultGet<T>(url: string): Promise<T> {
  const r = await fetch(url, { cache: 'no-store' })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error((j as { message?: string }).message ?? 'Could not load.')
  return j as T
}

export const vaultStatusKey = ['vault-status'] as const
export const useVaultStatus = () => useQuery({ queryKey: vaultStatusKey, queryFn: () => vaultGet<VaultStatus>('/api/vault/status'), staleTime: 0 })

/** A vault answer saying this browser needs the check again; useUnlock's run asks and retries. */
export class Locked extends Error {}
const field = 'h-11 text-base md:text-base'
const select = 'h-11 w-full rounded-md border bg-background px-2 text-base'

/** Runs a vault action, first asking for Face ID / fingerprint (or the password) when this browser isn't unlocked. */
export function useUnlock() {
  const status = useVaultStatus()
  const [pending, setPending] = useState<null | (() => Promise<void>)>(null)
  const run = useCallback(async (fn: () => Promise<void>) => {
    const until = status.data?.unlockedUntil ?? 0
    if (until > Date.now() + 3000) {
      try {
        return await fn()
      } catch (e) {
        if (!(e instanceof Locked)) throw e
      }
    }
    setPending(() => fn)
  }, [status.data?.unlockedUntil])
  const dialog = (
    <UnlockDialog open={!!pending} passkeys={status.data?.passkeys ?? 0} passwordOk={status.data?.passwordOk ?? false} onClose={() => setPending(null)}
      onUnlocked={async () => {
        const fn = pending
        setPending(null)
        await status.refetch()
        if (fn) await fn().catch((e: Error) => { if (!(e instanceof Locked)) toast.error(e.message || 'Something went wrong. Try again.') })
      }} />
  )
  return { run, dialog, status }
}

function UnlockDialog({ open, passkeys, passwordOk, onClose, onUnlocked }: {
  open: boolean; passkeys: number; passwordOk: boolean; onClose: () => void; onUnlocked: () => Promise<void>
}) {
  const uid = useId()
  const { readOnly } = useReadOnly()   // viewing as someone: no new device (a vault write); unlock with the password only
  // 'none': no biometric on this device, and the LVE password isn't allowed (they have Face ID set up elsewhere)
  const [mode, setMode] = useState<'choose' | 'setup' | 'password' | 'none'>('choose')
  const [platform, setPlatform] = useState<boolean | null>(null)
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')

  useEffect(() => {
    if (!open) return
    let live = true
    void platformAuthenticatorIsAvailable().catch(() => false).then((yes) => {
      if (!live) return
      setProblem('')
      setPassword('')
      setPlatform(yes)
      setMode(!yes || (readOnly && passkeys === 0) ? (passwordOk ? 'password' : 'none') : passkeys > 0 ? 'choose' : 'setup')
    })
    return () => { live = false }
  }, [open, passkeys, passwordOk, readOnly])

  async function step(fn: () => Promise<string | null>) {
    setBusy(true)
    setProblem('')
    try {
      const p = await fn()
      if (p) setProblem(p)
      else {
        setPassword('')
        await onUnlocked()
      }
    } catch {
      setProblem('That didn’t work. Try again.')
    } finally {
      setBusy(false)
    }
  }

  const biometric = () => step(async () => {
    const o = await vaultPost('/api/vault/unlock', { step: 'options' })
    if (o.noPasskey) { if (!readOnly) setMode('setup'); return o.message ?? null }
    if (!o.ok) return o.message ?? 'Could not start the check.'
    let response
    try {
      response = await startAuthentication({ optionsJSON: o.options as never })
    } catch {
      return passwordOk ? 'Face ID / fingerprint didn’t finish. Try again, set up this device, or use your LVE password.'
        : `Face ID / fingerprint didn’t finish. Try again. If this is a new phone: ${ADD_DEVICE_REFUSED}`
    }
    const v = await vaultPost('/api/vault/unlock', { step: 'verify', response })
    return v.ok ? null : v.message ?? 'That check didn’t pass.'
  })
  const setup = () => step(async () => {
    const o = await vaultPost('/api/vault/passkey', { step: 'options', password })
    if (!o.ok) return o.message ?? 'Could not start the set-up.'
    let response
    try {
      response = await startRegistration({ optionsJSON: o.options as never })
    } catch {
      return 'Face ID / fingerprint set-up didn’t finish. Try again, or use your LVE password.'
    }
    const v = await vaultPost('/api/vault/passkey', { step: 'verify', response })
    return v.ok ? null : v.message ?? 'That check didn’t pass.'
  })
  const passwordCheck = () => step(async () => {
    const v = await vaultPost('/api/vault/unlock', { step: 'password', password })
    return v.ok ? null : v.message ?? 'That password is wrong.'
  })

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{mode === 'setup' ? 'Set up Face ID / fingerprint for LVE' : 'Check it’s you'}</DialogTitle>
          <DialogDescription>
            {mode === 'setup'
              ? 'Enter your LVE password, then your phone asks for Face ID or a fingerprint. After that, one check opens logins for 10 minutes.'
              : mode === 'none'
                ? `This device has no Face ID or fingerprint, and yours is set up on another device. Use that device, or ask the office to allow the LVE password. ${ADD_DEVICE_REFUSED}`
                : mode === 'password'
                ? platform === false ? 'This device has no Face ID or fingerprint, so enter your LVE password. It opens logins for 10 minutes.' : 'Enter your LVE password. It opens logins for 10 minutes.'
                : 'One check opens logins for 10 minutes. Every reveal is logged.'}
          </DialogDescription>
        </DialogHeader>
        {mode === 'none' ? null : mode === 'choose' ? (
          <Button className="h-11 text-base" disabled={busy} onClick={biometric}>{busy ? 'Checking…' : 'Use Face ID / fingerprint'}</Button>
        ) : (
          <form className="flex flex-col gap-2" onSubmit={(e) => { e.preventDefault(); if (password) void (mode === 'setup' ? setup() : passwordCheck()) }}>
            <label htmlFor={`${uid}pw`} className="font-medium">Your LVE password</label>
            <Input id={`${uid}pw`} type="password" autoComplete="current-password" value={password} className={field}
              onChange={(e) => setPassword(e.target.value)} />
            <Button type="submit" className="h-11 text-base" disabled={busy || !password}>
              {busy ? 'Checking…' : mode === 'setup' ? 'Set up Face ID / fingerprint' : 'Check my password'}
            </Button>
          </form>
        )}
        {problem && <p role="alert" className="text-destructive">{problem}</p>}
        <DialogFooter className="flex-col gap-2 sm:flex-row">
          {mode !== 'choose' && passkeys > 0 && platform && (
            <Button variant="outline" className="h-11 text-base" disabled={busy} onClick={() => setMode('choose')}>Use Face ID / fingerprint</Button>
          )}
          {/* A second device needs an unlock from the first (or the office's OK), so the dialog doesn't offer it then. */}
          {!readOnly && mode !== 'setup' && platform && (passkeys === 0 || passwordOk) && (
            <Button variant="outline" className="h-11 text-base" disabled={busy} onClick={() => setMode('setup')}>Set up this device</Button>
          )}
          {mode !== 'password' && passwordOk && (
            <Button variant="outline" className="h-11 text-base" disabled={busy} onClick={() => setMode('password')}>Use my LVE password instead</Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

const shown = (ms: number) => Math.max(0, Math.ceil(ms / 1000))

/** The Logins section of a site (office site page, tech Site tab). `deviceId` shows that device's logins first. */
export function SiteLogins({ propertyId, deviceId = null, canDelete = false }: { propertyId: string; deviceId?: string | null; canDelete?: boolean }) {
  const queryClient = useQueryClient()
  const { run, dialog, status } = useUnlock()
  const { readOnly } = useReadOnly()   // viewing as someone: logins can be looked at, not added, changed or deleted
  const key = ['vault-logins', propertyId]
  // The list itself needs the check (it names portals and usernames) and each load is logged, so no refetch on focus.
  const logins = useQuery({
    queryKey: key, enabled: status.data?.ready === true, retry: false, refetchOnWindowFocus: false,
    queryFn: async () => {
      const r = await fetch(`/api/vault/logins?site=${propertyId}`, { cache: 'no-store' })
      const j = await r.json().catch(() => ({}))
      if (r.status === 401 && j.locked) throw new Locked()
      if (!r.ok) throw new Error(j.message ?? 'Could not load.')
      return j.logins as VaultLogin[]
    },
  })
  const showLogins = () => run(async () => {
    const r = await logins.refetch()
    if (r.error instanceof Locked) throw new Locked()
  }).catch((e: Error) => void toast.error(e.message))
  const [revealed, setRevealed] = useState<Record<string, { secret: string; notes: string; until: number }>>({})
  const [now, setNow] = useState(() => Date.now())
  const [editing, setEditing] = useState<null | { login?: VaultLogin; secret: string; notes: string }>(null)
  const [onlyDevice, setOnlyDevice] = useState(!!deviceId)

  // the 30-second clock; a value past its time is dropped from memory
  const anyShown = Object.keys(revealed).length > 0
  useEffect(() => {
    if (!anyShown) return
    const t = setInterval(() => {
      const n = Date.now()
      setNow(n)
      setRevealed((r) => Object.fromEntries(Object.entries(r).filter(([, v]) => v.until > n)))
    }, 1000)
    return () => clearInterval(t)
  }, [anyShown])

  async function fetchSecret(id: string, action: 'reveal' | 'copy') {
    const r = await vaultPost('/api/vault/reveal', { id, action })
    if (r.locked) throw new Locked()
    if (!r.ok) throw new Error(r.message ?? 'Could not show it.')
    return { secret: String(r.secret ?? ''), notes: String(r.notes ?? '') }
  }

  const reveal = (l: VaultLogin) => run(async () => {
    const v = await fetchSecret(l.id, 'reveal')
    setNow(Date.now())
    setRevealed((r) => ({ ...r, [l.id]: { ...v, until: Date.now() + REVEAL_SECONDS * 1000 } }))
  }).catch((e: Error) => void toast.error(e.message))

  const copy = (l: VaultLogin) => run(async () => {
    // Safari needs the clipboard write started inside the tap, with the text to follow.
    const text = fetchSecret(l.id, 'copy').then((v) => v.secret)
    if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
      await navigator.clipboard.write([new ClipboardItem({ 'text/plain': text.then((t) => new Blob([t], { type: 'text/plain' })) })])
    } else {
      await navigator.clipboard.writeText(await text)
    }
    toast.success('Copied. LVE can’t clear your clipboard: paste it, then copy something else over it.')
  }).catch((e: Error) => void toast.error(e instanceof Locked ? 'Check it’s you first.' : e.message || 'Could not copy.'))

  const edit = (l: VaultLogin) => run(async () => {
    const v = await fetchSecret(l.id, 'reveal')
    setEditing({ login: l, ...v })
  }).catch((e: Error) => void toast.error(e.message))

  const remove = (l: VaultLogin) => confirm(`Delete the login "${l.name}"? The office can still see its history.`) && run(async () => {
    const r = await vaultPost(`/api/vault/logins?id=${l.id}`, {}, 'DELETE')
    if (r.locked) throw new Locked()
    if (!r.ok) throw new Error(r.message ?? 'Could not delete it.')
    toast.success('Login deleted')
    await queryClient.invalidateQueries({ queryKey: key })
  }).catch((e: Error) => void toast.error(e.message))

  if (status.isError) return <p className="text-ink-muted">Could not load logins. Check your connection.</p>
  if (!status.data) return <p className="text-ink-muted">Loading…</p>
  if (!status.data.ready) return <p className="text-ink-muted">{VAULT_NOT_READY}.</p>

  const all = logins.data ?? []
  const list = onlyDevice && deviceId ? all.filter((l) => l.deviceId === deviceId) : all
  return (
    <section aria-label="Logins" className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        {!readOnly && <Button className="h-11 text-base" onClick={() => setEditing({ secret: '', notes: '' })}>
          <KeyRound className="size-4" aria-hidden /> Add login
        </Button>}
        {onlyDevice && deviceId && (
          <Button variant="outline" className="h-11 text-base" onClick={() => setOnlyDevice(false)}>Show all logins</Button>
        )}
      </div>
      {logins.error instanceof Locked ? (
        <div className="flex flex-col items-start gap-2">
          <p className="text-ink-muted">Logins are hidden until you check it’s you. Every look is logged.</p>
          <Button variant="outline" className="h-11 text-base" onClick={showLogins}><Eye className="size-4" aria-hidden /> Show logins</Button>
        </div>
      ) : logins.isError ? <p className="text-ink-muted">Could not load logins. {logins.error.message}</p>
        : !logins.data ? <p className="text-ink-muted">Loading…</p>
          : list.length === 0 ? <p className="text-ink-muted">{onlyDevice && deviceId ? 'No login for this device yet.' : 'No logins at this site yet.'}</p>
            : (
              <ul className="flex flex-col divide-y divide-line2">
                {list.map((l) => {
                  const r = revealed[l.id]
                  return (
                    <li key={l.id} aria-label={l.name} className="flex min-w-0 flex-col gap-2 py-3">
                      <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
                        <span className="min-w-0 font-medium break-words">{l.name}</span>
                        <span className="text-ink-muted">{kindLabel(l.kind)}</span>
                      </div>
                      <dl className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1">
                        {l.username && <><dt className="text-ink-muted">Username</dt><dd className="break-all">{l.username}</dd></>}
                        <dt className="text-ink-muted">Password</dt>
                        <dd className="break-all font-mono" aria-live="polite">
                          {r ? <>{r.secret} <span className="font-sans text-ink-muted">(hides in {shown(r.until - now)} s)</span></> : '••••••••'}
                        </dd>
                        {l.url && <><dt className="text-ink-muted">URL / IP</dt><dd className="break-all">{l.url}</dd></>}
                        {l.deviceLabel && <><dt className="text-ink-muted">Device</dt><dd className="break-words">{l.deviceLabel}</dd></>}
                        {r?.notes && <><dt className="text-ink-muted">Notes</dt><dd className="break-words whitespace-pre-wrap">{r.notes}</dd></>}
                      </dl>
                      <p className="text-ink-muted">
                        Changed by {l.updatedBy || 'someone'} on {new Date(l.updatedAt).toLocaleDateString('en-US', { timeZone: 'America/Phoenix' })}
                        {l.hasNotes && !r && ' · has notes'}
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {r ? (
                          <Button variant="outline" className="h-11 text-base" onClick={() => setRevealed((x) => Object.fromEntries(Object.entries(x).filter(([id]) => id !== l.id)))}>
                            <EyeOff className="size-4" aria-hidden /> Hide password
                          </Button>
                        ) : (
                          <Button variant="outline" className="h-11 text-base" aria-label={`Reveal password for ${l.name}`} onClick={() => reveal(l)}>
                            <Eye className="size-4" aria-hidden /> Reveal password
                          </Button>
                        )}
                        <Button variant="outline" className="h-11 text-base" aria-label={`Copy password for ${l.name}`} onClick={() => copy(l)}>
                          <Copy className="size-4" aria-hidden /> Copy password
                        </Button>
                        {!readOnly && <Button variant="outline" className="h-11 text-base" aria-label={`Edit login ${l.name}`} onClick={() => edit(l)}>Edit login</Button>}
                        {canDelete && !readOnly && <Button variant="outline" className="h-11 text-base" onClick={() => remove(l)}>Delete login</Button>}
                      </div>
                    </li>
                  )
                })}
              </ul>
            )}
      {editing && (
        <LoginDialog propertyId={propertyId} deviceId={deviceId} start={editing} run={run}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); setRevealed({}); void queryClient.invalidateQueries({ queryKey: key }) }} />
      )}
      {dialog}
    </section>
  )
}

function LoginDialog({ propertyId, deviceId, start, run, onClose, onSaved }: {
  propertyId: string; deviceId: string | null; start: { login?: VaultLogin; secret: string; notes: string }
  run: (fn: () => Promise<void>) => Promise<void>; onClose: () => void; onSaved: () => void
}) {
  const uid = useId()
  const l = start.login
  const [f, setF] = useState({
    kind: (l?.kind ?? 'camera') as LoginKind, name: l?.name ?? '', username: l?.username ?? '', url: l?.url ?? '',
    secret: start.secret, notes: start.notes, deviceId: l ? l.deviceId ?? '' : deviceId ?? '',
  })
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((o) => ({ ...o, [k]: v }))
  const devices = useQuery({
    queryKey: ['vault-devices', propertyId],
    queryFn: async () => {
      const { data, error } = await createClient().from('devices').select('id, label, location').eq('property_id', propertyId).eq('status', 'active').order('label').order('id')
      if (error) throw error
      return data
    },
  })
  const saving = useRef(false)

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (saving.current) return
    saving.current = true
    setBusy(true)
    setProblem('')
    await run(async () => {
      const r = await vaultPost('/api/vault/logins', { ...f, id: l?.id, propertyId, deviceId: f.deviceId || null })
      if (r.locked) throw new Locked()
      if (!r.ok) { setProblem(r.message ?? 'Not saved. Try again.'); return }
      toast.success('Saved')
      onSaved()
    }).catch(() => setProblem('Not saved. Try again.'))
    saving.current = false
    setBusy(false)
  }

  const strength = passwordStrength(f.secret)
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{l ? `Edit login ${l.name}` : 'Add login'}</DialogTitle>
          <DialogDescription>Encrypted before it is saved. Everyone who can reveal it is logged.</DialogDescription>
        </DialogHeader>
        <form id={`${uid}form`} onSubmit={save} className="flex min-w-0 flex-col gap-3">
          <div className="flex flex-col gap-1">
            <label htmlFor={`${uid}kind`} className="font-medium">Type</label>
            <select id={`${uid}kind`} className={select} value={f.kind} onChange={(e) => set('kind', e.target.value as LoginKind)}>
              {LOGIN_KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor={`${uid}name`} className="font-medium">Name</label>
            <Input id={`${uid}name`} className={field} value={f.name} onChange={(e) => set('name', e.target.value)} autoComplete="off" placeholder="Lobby NVR" />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor={`${uid}user`} className="font-medium">Username</label>
            <Input id={`${uid}user`} className={field} value={f.username} onChange={(e) => set('username', e.target.value)} autoComplete="off" autoCapitalize="none" spellCheck={false} />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor={`${uid}secret`} className="font-medium">Password or code</label>
            <div className="flex min-w-0 gap-2">
              <Input id={`${uid}secret`} className={`${field} min-w-0 flex-1 font-mono`} type={show ? 'text' : 'password'} value={f.secret}
                onChange={(e) => set('secret', e.target.value)} autoComplete="new-password" autoCapitalize="none" spellCheck={false}
                aria-describedby={`${uid}strength`} />
              <Button type="button" variant="outline" className="h-11 w-11 shrink-0" aria-label={show ? 'Hide password' : 'Show password'} onClick={() => setShow(!show)}>
                {show ? <EyeOff className="size-4" aria-hidden /> : <Eye className="size-4" aria-hidden />}
              </Button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" variant="outline" className="h-11 text-base" onClick={() => { set('secret', generatePassword()); setShow(true) }}>Generate password</Button>
              <span id={`${uid}strength`} className="text-ink-muted">Strength: {strength}</span>
            </div>
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor={`${uid}url`} className="font-medium">URL / IP</label>
            <Input id={`${uid}url`} className={field} value={f.url} onChange={(e) => set('url', e.target.value)} autoComplete="off" autoCapitalize="none" spellCheck={false} />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor={`${uid}device`} className="font-medium">Device</label>
            <select id={`${uid}device`} className={select} value={f.deviceId} onChange={(e) => set('deviceId', e.target.value)}>
              <option value="">No device</option>
              {(devices.data ?? []).map((d) => <option key={d.id} value={d.id}>{d.label || d.location}</option>)}
              {f.deviceId && !devices.data?.some((d) => d.id === f.deviceId) && <option value={f.deviceId}>{l?.deviceLabel || 'This device'}</option>}
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor={`${uid}notes`} className="font-medium">Notes</label>
            <Textarea id={`${uid}notes`} className="text-base md:text-base" value={f.notes} onChange={(e) => set('notes', e.target.value)} />
            <p className="text-ink-muted">Encrypted like the password.</p>
          </div>
          {problem && <p role="alert" className="text-destructive">{problem}</p>}
        </form>
        <DialogFooter>
          <Button type="button" variant="outline" className="h-11 text-base" disabled={busy} onClick={onClose}>Cancel</Button>
          <Button type="submit" form={`${uid}form`} className="h-11 text-base" disabled={busy}>{busy ? 'Saving…' : 'Save login'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
