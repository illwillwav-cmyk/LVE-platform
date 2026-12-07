'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { toast } from 'sonner'
import { addPerson, resetPassword, setAccess } from '@/app/(app)/actions'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { CARD_BODY, CELL_SUB, StudioCard, TBL, TBL_CELL, TBL_HEAD } from '@/components/ui/studio-page'
import type { Role } from '@/lib/auth'
import { vaultPost } from '@/components/vault/site-logins'
import { createClient } from '@/lib/supabase/client'

type Profile = { id: string; full_name: string; role: Role; removed: boolean; devices: number }

export function UsersTab({ profiles, currentUserId }: { profiles: Profile[]; currentUserId: string }) {
  const router = useRouter()
  const [pending, setPending] = useState(false)
  const [roles, setRoles] = useState<Record<string, Role>>({})
  const [removing, setRemoving] = useState<Profile | null>(null)
  const [accessPending, setAccessPending] = useState<string | null>(null)
  // Shown once, never kept: closing the dialog is the last the app sees of it.
  const [starting, setStarting] = useState<{ name: string; password: string; removed?: boolean } | null>(null)
  const [resetPending, setResetPending] = useState<string | null>(null)

  async function onReset(p: Profile) {
    setResetPending(p.id)
    const result = await resetPassword(p.id)
    setResetPending(null)
    if (!result.ok) return toast.error(result.message)
    setStarting({ name: p.full_name, password: result.password, removed: p.removed })
  }

  async function copyStarting() {
    try {
      await navigator.clipboard.writeText(starting!.password)
      toast.success('Copied')
    } catch {
      toast.error('Could not copy. Select the password and copy it yourself.')
    }
  }

  async function changeAccess(p: Profile, restore: boolean) {
    setAccessPending(p.id)
    const result = await setAccess(p.id, restore)
    setAccessPending(null)
    setRemoving(null)
    if (!result.ok) return toast.error(result.message)
    toast.success(restore ? `${p.full_name} can sign in again. Assign them to tasks to give them jobs.` : `${p.full_name} can no longer sign in.`)
    router.refresh()
  }

  // A lost phone: their Face ID / fingerprint stops opening the vault at once.
  async function removeDevices(p: Profile) {
    if (!confirm(`Remove ${p.full_name}'s Face ID / fingerprint devices? They set up again with their password.`)) return
    const r = await vaultPost('/api/vault/office', { action: 'remove_devices', userId: p.id })
    if (!r.ok) return toast.error(r.message ?? 'Not removed. Try again.')
    toast.success(`Removed ${p.full_name}'s devices`)
    router.refresh()
  }

  async function onAdd(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const formEl = event.currentTarget
    const form = new FormData(formEl)
    setPending(true)
    const fullName = String(form.get('fullName'))
    const result = await addPerson({ email: String(form.get('email')), fullName, role: form.get('role') as Role })
    setPending(false)
    if (!result.ok) return toast.error(result.message)
    setStarting({ name: fullName, password: result.password })
    formEl.reset()
    router.refresh()
  }

  async function onRoleChange(id: string, role: Role, previous: Role) {
    setRoles((r) => ({ ...r, [id]: role })) // shows instantly
    const { error } = await createClient().from('profiles').update({ role }).eq('id', id)
    if (error) {
      setRoles((r) => ({ ...r, [id]: previous }))
      toast.error(error.message)
    }
  }

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <StudioCard title="People" count={profiles.length}>
        <div className="overflow-x-auto">
          <table className={TBL}>
            <thead>
              <tr><th className={TBL_HEAD}>Name</th><th className={TBL_HEAD}>Role</th><th className={TBL_HEAD}>Access</th></tr>
            </thead>
            <tbody>
              {profiles.map((p) => {
                const role = roles[p.id] ?? p.role
                const sub = [p.removed && 'Access removed', p.devices > 0 && `${p.devices} Face ID ${p.devices === 1 ? 'device' : 'devices'}`].filter(Boolean).join(' · ')
                return (
                  <tr key={p.id}>
                    <td className={`${TBL_CELL} min-w-36 break-words`}>
                      <span className="block font-semibold text-ink">{p.full_name}</span>
                      {sub && <span className={CELL_SUB}>{sub}</span>}
                    </td>
                    <td className={TBL_CELL}>
                      <select
                        aria-label={`Role for ${p.full_name}`}
                        className="h-[34px] rounded-lg border border-line bg-surface px-2 max-sm:text-base pointer-coarse:h-11"
                        value={role}
                        disabled={p.id === currentUserId}
                        onChange={(e) => onRoleChange(p.id, e.target.value as Role, role)}
                      >
                        <option value="office">Office</option>
                        <option value="supervisor">Supervisor</option>
                        <option value="tech">Tech</option>
                      </select>
                    </td>
                    <td className={TBL_CELL}>
                      {p.id === currentUserId ? null : (
                        <span className="flex flex-wrap items-center gap-2">
                          {p.removed ? (
                            <Button variant="outline" size="sm" disabled={accessPending === p.id} onClick={() => changeAccess(p, true)}>
                              {accessPending === p.id ? 'Restoring…' : 'Restore access'}
                            </Button>
                          ) : (
                            <Button variant="outline" size="sm" disabled={accessPending === p.id} onClick={() => setRemoving(p)}>
                              Remove access
                            </Button>
                          )}
                          <Button variant="outline" size="sm" disabled={resetPending === p.id} onClick={() => onReset(p)}>
                            {resetPending === p.id ? 'Resetting…' : 'Reset password'}
                          </Button>
                        </span>
                      )}
                      {p.devices > 0 && (
                        <Button variant="outline" size="sm" className="mt-1" onClick={() => removeDevices(p)}>
                          Remove Face ID devices ({p.devices})
                        </Button>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <p className="border-t border-line2 px-4 py-3 text-sm text-ink-muted max-sm:text-base">
          Supervisors see every active job’s hours and material costs in the field app, never labor rates, labor dollars or sell totals.
        </p>
      </StudioCard>

      <Dialog open={!!removing} onOpenChange={(o) => !o && !accessPending && setRemoving(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Remove access for {removing?.full_name}?</DialogTitle>
            <DialogDescription>
              They are signed out and cannot sign in again, and they are taken off every task. Their notes, reports and
              time entries stay. You can restore access later.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" disabled={!!accessPending} onClick={() => setRemoving(null)}>
              Cancel
            </Button>
            <Button variant="destructive" disabled={!!accessPending} onClick={() => removing && changeAccess(removing, false)}>
              {accessPending ? 'Removing…' : 'Remove access'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!starting} onOpenChange={(o) => !o && setStarting(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Starting password for {starting?.name}</DialogTitle>
            <DialogDescription>
              Give this to {starting?.name} in person. They choose their own password the first time they sign in.
              {starting?.removed && ' They cannot sign in until you restore access.'}
            </DialogDescription>
          </DialogHeader>
          <p aria-label="Starting password" className="rounded-md border bg-muted px-3 py-2 font-mono text-lg select-all break-all">
            {starting?.password}
          </p>
          <p className="text-sm text-ink-muted">You will not see it again after you close this.</p>
          <DialogFooter>
            <Button variant="outline" onClick={copyStarting}>
              Copy
            </Button>
            <Button onClick={() => setStarting(null)}>Done</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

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
        <div className="flex flex-col gap-2">
          <Label htmlFor="role">Role</Label>
          <select id="role" name="role" defaultValue="tech" className="h-[34px] rounded-lg border border-line bg-surface px-2 max-sm:text-base pointer-coarse:h-11">
            <option value="tech">Tech</option>
            <option value="supervisor">Supervisor</option>
            <option value="office">Office</option>
          </select>
        </div>
        <Button type="submit" disabled={pending}>
          {pending ? 'Adding…' : 'Add person'}
        </Button>
      </form>
      </StudioCard>
    </div>
  )
}
