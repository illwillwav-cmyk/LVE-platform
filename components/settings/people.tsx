'use client'

import { cn } from 'cn'
import { ChevronRight } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { toast } from 'sonner'
import { addPerson, resetPassword, setAccess } from '@/app/(app)/actions'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { CARD_BODY, CARD_PILL, CARD_ROWS, StudioCard } from '@/components/ui/studio-page'
import { vaultPost } from '@/components/vault/site-logins'
import { BASE_LABEL, type Base } from '@/lib/permissions'

export type RoleOption = { id: string; name: string; base: Base; built_in: boolean }
export type PersonRow = { id: string; full_name: string; email: string; role: RoleOption | null; removed: boolean; devices: number; overrides: number }

export const SELECT = 'h-[34px] rounded-lg border border-line bg-surface px-2 text-sm max-sm:text-base pointer-coarse:h-11 max-lg:h-11'
const BASES: Base[] = ['office', 'supervisor', 'tech']

/** A role picker: role names grouped by app. */
export function RoleOptions({ roles }: { roles: RoleOption[] }) {
  return BASES.map((b) => (
    <optgroup key={b} label={BASE_LABEL[b]}>
      {roles.filter((r) => r.base === b).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
    </optgroup>
  ))
}

const sub = (p: PersonRow) => [p.email, p.devices > 0 && `${p.devices} Face ID ${p.devices === 1 ? 'device' : 'devices'}`, p.removed && 'Access removed']
  .filter(Boolean).join(' · ')

/** The people list: the whole row opens the person, 52 px. A table's columns from sm, two lines and a chevron on a phone. */
export function PeopleList({ people }: { people: PersonRow[] }) {
  const GRID = 'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1.2fr)_7rem_1rem]'
  return (
    <StudioCard title="People" count={people.length}>
      <div aria-hidden className={cn(GRID, 'hidden border-b border-line2 px-4 py-2 text-[11.5px] font-medium text-ink-muted sm:grid')}>
        <span>Name</span><span>Role</span><span>Overrides</span><span />
      </div>
      <ul className={CARD_ROWS}>
        {people.map((p) => (
          <li key={p.id}>
            <Link href={`/settings/people/${p.id}`} className={cn(GRID, 'min-h-[52px] px-4 py-2 hover:bg-sunken/60')}>
              <span className="min-w-0">
                <span className="block font-semibold break-words text-ink max-sm:text-base">{p.full_name || 'No name'}</span>
                <span className="block text-xs break-words text-ink-muted max-sm:text-base">
                  <span className="sm:hidden">{p.role?.name ?? 'No role'} · </span>{sub(p)}
                </span>
              </span>
              <span className="hidden min-w-0 items-center gap-1.5 sm:flex">
                <span className="truncate text-sm text-ink">{p.role?.name ?? 'No role'}</span>
                {p.role && <span className={CARD_PILL}>{BASE_LABEL[p.role.base].replace(' app', '')}</span>}
              </span>
              <span className="hidden sm:block">
                {p.overrides > 0 && <span className={CARD_PILL}>{p.overrides} {p.overrides === 1 ? 'change' : 'changes'}</span>}
              </span>
              <ChevronRight className="size-4 text-ink-muted" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
    </StudioCard>
  )
}

/** Shown once, never kept: closing the dialog is the last the app sees of it. */
export function StartingPasswordDialog({ starting, onClose }: { starting: { name: string; password: string; removed?: boolean } | null; onClose: () => void }) {
  async function copy() {
    try {
      await navigator.clipboard.writeText(starting!.password)
      toast.success('Copied')
    } catch {
      toast.error('Could not copy. Select the password and copy it yourself.')
    }
  }
  return (
    <Dialog open={!!starting} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Starting password for {starting?.name}</DialogTitle>
          <DialogDescription>
            Give this to {starting?.name} in person. They choose their own password the first time they sign in.
            {starting?.removed && ' They cannot sign in until you restore access.'}
          </DialogDescription>
        </DialogHeader>
        <p aria-label="Starting password" className="rounded-md border bg-muted px-3 py-2 font-mono text-lg select-all break-all">{starting?.password}</p>
        <p className="text-sm text-ink-muted">You will not see it again after you close this.</p>
        <DialogFooter>
          <Button variant="outline" onClick={copy}>Copy</Button>
          <Button onClick={onClose}>Done</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function AddPersonCard({ roles }: { roles: RoleOption[] }) {
  const router = useRouter()
  const [pending, setPending] = useState(false)
  const [starting, setStarting] = useState<{ name: string; password: string } | null>(null)
  const tech = roles.find((r) => r.built_in && r.base === 'tech')

  async function onAdd(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const formEl = event.currentTarget
    const form = new FormData(formEl)
    setPending(true)
    const fullName = String(form.get('fullName'))
    const result = await addPerson({ email: String(form.get('email')), fullName, roleId: String(form.get('role')) })
    setPending(false)
    if (!result.ok) return toast.error(result.message)
    setStarting({ name: fullName, password: result.password })
    formEl.reset()
    router.refresh()
  }

  return (
    <StudioCard title="Add a person">
      <form onSubmit={onAdd} className={`${CARD_BODY} flex flex-wrap items-end gap-3`}>
        <div className="flex min-w-0 flex-1 basis-40 flex-col gap-2">
          <Label htmlFor="fullName">Name</Label>
          <Input id="fullName" name="fullName" autoComplete="off" required />
        </div>
        <div className="flex min-w-0 flex-1 basis-40 flex-col gap-2">
          <Label htmlFor="email">Email</Label>
          <Input id="email" name="email" type="email" autoComplete="off" spellCheck={false} required />
        </div>
        <div className="flex min-w-0 flex-col gap-2 max-sm:basis-full">
          <Label htmlFor="role">Role</Label>
          <select id="role" name="role" defaultValue={tech?.id} required className={SELECT}><RoleOptions roles={roles} /></select>
        </div>
        <Button type="submit" disabled={pending} className="max-sm:w-full">{pending ? 'Adding…' : 'Add person'}</Button>
      </form>
      <StartingPasswordDialog starting={starting} onClose={() => setStarting(null)} />
    </StudioCard>
  )
}

/** Remove/restore access, reset password and remove Face ID devices: the person page's Access card. */
export function AccessCard({ person, self }: { person: { id: string; full_name: string; removed: boolean; devices: number }; self: boolean }) {
  const router = useRouter()
  const [confirming, setConfirming] = useState(false)
  const [pending, setPending] = useState<'access' | 'reset' | 'devices' | null>(null)
  const [starting, setStarting] = useState<{ name: string; password: string; removed?: boolean } | null>(null)
  const p = person

  async function changeAccess(restore: boolean) {
    setPending('access')
    const result = await setAccess(p.id, restore)
    setPending(null)
    setConfirming(false)
    if (!result.ok) return toast.error(result.message)
    toast.success(restore ? `${p.full_name} can sign in again. Assign them to tasks to give them jobs.` : `${p.full_name} can no longer sign in.`)
    router.refresh()
  }
  async function onReset() {
    setPending('reset')
    const result = await resetPassword(p.id)
    setPending(null)
    if (!result.ok) return toast.error(result.message)
    setStarting({ name: p.full_name, password: result.password, removed: p.removed })
  }
  // A lost phone: their Face ID / fingerprint stops opening the vault at once.
  async function removeDevices() {
    if (!confirm(`Remove ${p.full_name}'s Face ID / fingerprint devices? They set up again with their password.`)) return
    setPending('devices')
    const r = await vaultPost('/api/vault/office', { action: 'remove_devices', userId: p.id })
    setPending(null)
    if (!r.ok) return toast.error(r.message ?? 'Not removed. Try again.')
    toast.success(`Removed ${p.full_name}'s devices`)
    router.refresh()
  }

  return (
    <StudioCard title="Access">
      <div className={`${CARD_BODY} flex flex-wrap items-center gap-2`}>
        {self ? (
          <p className="text-sm text-ink-muted max-sm:text-base">This is you. Ask another admin to change your access or password.</p>
        ) : (
          <>
            <p className="basis-full text-sm text-ink2 max-sm:text-base">{p.removed ? 'Access removed: they can’t sign in.' : 'Can sign in.'}</p>
            {p.removed ? (
              <Button variant="outline" disabled={!!pending} onClick={() => changeAccess(true)}>{pending === 'access' ? 'Restoring…' : 'Restore access'}</Button>
            ) : (
              <Button variant="outline" disabled={!!pending} onClick={() => setConfirming(true)}>Remove access</Button>
            )}
            <Button variant="outline" disabled={!!pending} onClick={onReset}>{pending === 'reset' ? 'Resetting…' : 'Reset password'}</Button>
          </>
        )}
        {p.devices > 0 && !self && (
          <Button variant="outline" disabled={!!pending} onClick={removeDevices}>Remove Face ID devices ({p.devices})</Button>
        )}
      </div>
      <Dialog open={confirming} onOpenChange={(o) => !o && !pending && setConfirming(false)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Remove access for {p.full_name}?</DialogTitle>
            <DialogDescription>
              They are signed out and cannot sign in again, and they are taken off every task. Their notes, reports and
              time entries stay. You can restore access later.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" disabled={!!pending} onClick={() => setConfirming(false)}>Cancel</Button>
            <Button variant="destructive" disabled={!!pending} onClick={() => changeAccess(false)}>{pending ? 'Removing…' : 'Remove access'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <StartingPasswordDialog starting={starting} onClose={() => setStarting(null)} />
    </StudioCard>
  )
}
