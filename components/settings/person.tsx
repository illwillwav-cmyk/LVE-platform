'use client'

import { cn } from 'cn'
import { Lock } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useMemo, useState } from 'react'
import { toast } from 'sonner'
import { RoleOptions, SELECT, type RoleOption } from '@/components/settings/people'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { CARD_BODY, CARD_ROWS, SEG, SEG_TAB, StudioCard } from '@/components/ui/studio-page'
import { AREAS, BASE_LABEL, canHold, effectiveRow, lockReason, PERMISSION_ORDER, PERMISSIONS, type Base, type Override, type Permission } from '@/lib/permissions'
import { createClient } from '@/lib/supabase/client'

/** The staged-save bar: what changes, Discard and Save. Pinned to the bottom while something is staged. */
export function SaveBar({ summary, pending, onDiscard, onSave }: { summary: string; pending: boolean; onDiscard: () => void; onSave: () => void }) {
  return (
    <div role="region" aria-label="Unsaved changes"
      className="sticky bottom-[calc(var(--office-bar,0px)+0.75rem)] z-10 flex flex-wrap items-center gap-2 rounded-[12px] border border-line bg-surface px-4 py-2.5 shadow-card max-sm:bottom-[calc(var(--office-bar,0px)+5rem)]">
      <p className="min-w-0 flex-1 text-sm break-words text-ink max-sm:basis-full max-sm:text-base">{summary}</p>
      <Button variant="outline" className="max-lg:min-h-11 pointer-coarse:min-h-11" disabled={pending} onClick={onDiscard}>Discard</Button>
      <Button className="max-lg:min-h-11 pointer-coarse:min-h-11" disabled={pending} onClick={onSave}>{pending ? 'Saving…' : 'Save changes'}</Button>
    </div>
  )
}

/** Money confirm: "Purchasing (1 person) will see labor rates…" — opened by Save when a money permission changes. */
export function MoneyConfirm({ lines, onCancel, onConfirm, pending }: { lines: string[]; onCancel: () => void; onConfirm: () => void; pending: boolean }) {
  return (
    <Dialog open={lines.length > 0} onOpenChange={(o) => !o && !pending && onCancel()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Change who sees money?</DialogTitle>
          <DialogDescription render={<div />}>
            <ul className="list-disc pl-5">{lines.map((l) => <li key={l}>{l}</li>)}</ul>
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" disabled={pending} onClick={onCancel}>Cancel</Button>
          <Button disabled={pending} onClick={onConfirm}>{pending ? 'Saving…' : 'Save changes'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

const moneyWords: Partial<Record<Permission, string>> = {
  'money.costs': 'material costs and vendor prices', 'money.labor': 'labor rates and labor dollars on every job', 'money.sell': 'sell prices and billed amounts',
}
export const moneyLine = (who: string, p: Permission, on: boolean) => `${who} will ${on ? '' : 'no longer '}see ${moneyWords[p]}.`

/** The person page's Role card: a role picker and Save; a change of app is confirmed and lists the overrides it drops. */
export function RoleCard({ person, roles, overrides, self }: {
  person: { id: string; full_name: string; role_id: string | null }; roles: RoleOption[]; overrides: Permission[]; self: boolean
}) {
  const router = useRouter()
  const [roleId, setRoleId] = useState(person.role_id ?? '')
  const [confirm, setConfirm] = useState(false)
  const [pending, setPending] = useState(false)
  const from = roles.find((r) => r.id === person.role_id)
  const to = roles.find((r) => r.id === roleId)
  const dropped = to ? overrides.filter((p) => !canHold(to.base, p)) : []

  async function save() {
    setPending(true)
    const { error } = await createClient().rpc('set_person_role', { p_user: person.id, p_role: roleId })
    setPending(false)
    setConfirm(false)
    if (error) return toast.error(error.message)
    toast.success(`${person.full_name} is now ${to?.name}`)
    router.refresh()
  }

  return (
    <StudioCard title="Role">
      <div className={`${CARD_BODY} flex flex-wrap items-end gap-3`}>
        <label className="flex min-w-0 flex-col gap-2 text-sm font-medium max-sm:basis-full max-sm:text-base">
          Role
          <select aria-label={`Role for ${person.full_name}`} className={cn(SELECT, 'min-w-56 max-sm:w-full')} value={roleId} disabled={self}
            onChange={(e) => setRoleId(e.target.value)}>
            <RoleOptions roles={roles} />
          </select>
        </label>
        <Button disabled={self || pending || roleId === (person.role_id ?? '')} className="max-lg:min-h-11 pointer-coarse:min-h-11"
          onClick={() => (from?.base !== to?.base ? setConfirm(true) : save())}>
          {pending ? 'Saving…' : 'Save role'}
        </Button>
        {self && <p className="basis-full text-sm text-ink-muted max-sm:text-base">Ask another admin to change your role.</p>}
      </div>
      <Dialog open={confirm} onOpenChange={(o) => !o && !pending && setConfirm(false)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Move {person.full_name} to {to?.name}?</DialogTitle>
            <DialogDescription render={<div />}>
              <p>
                Moving {person.full_name} from {from?.name ?? 'no role'} to {to?.name} ({to && BASE_LABEL[to.base]}): they will land on{' '}
                {to?.base === 'office' ? 'the office home' : to?.base === 'supervisor' ? 'the field app' : 'the tech app'}
                {to?.base === 'office' ? ' and see what the role ticks. Their phone keeps working in Field mode.' : '.'}
              </p>
              {dropped.length > 0 && (
                <p className="mt-2">These overrides are dropped: {dropped.map((p) => PERMISSIONS[p].label).join(', ')}.</p>
              )}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" disabled={pending} onClick={() => setConfirm(false)}>Cancel</Button>
            <Button disabled={pending} onClick={save}>{pending ? 'Moving…' : `Move to ${to?.name}`}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </StudioCard>
  )
}

const SEG_OPTS: { value: Override | 'role'; label: string }[] = [{ value: 'role', label: 'Role default' }, { value: 'allow', label: 'Allow' }, { value: 'deny', label: 'Deny' }]

/** The person page's Permissions card: per permission, Role default / Allow / Deny, staged and saved in one call. */
export function PermissionsCard({ person, base, roleName, rolePerms, overrides, self }: {
  person: { id: string; full_name: string }; base: Base; roleName: string; rolePerms: Permission[]
  overrides: Partial<Record<Permission, Override>>; self: boolean
}) {
  const router = useRouter()
  const role = useMemo(() => new Set(rolePerms), [rolePerms])
  const [staged, setStaged] = useState(overrides)
  const [note, setNote] = useState('')
  const [pending, setPending] = useState(false)
  const [confirmLines, setConfirmLines] = useState<string[]>([])
  const changed = PERMISSION_ORDER.filter((p) => (staged[p] ?? undefined) !== (overrides[p] ?? undefined))
  const first = person.full_name.split(' ')[0] || person.full_name

  function set(p: Permission, v: Override) {
    const next = { ...staged, [p]: v }
    if (!v) delete next[p]
    // Allowing something that needs another permission allows that too (the database would leave it off otherwise).
    const added: Permission[] = []
    if (v === 'allow') for (const q of PERMISSIONS[p].requires) if (!effectiveRow(base, role, next, q).on) { next[q] = 'allow'; added.push(q) }
    setStaged(next)
    setNote(added.length ? `Also allows ${added.map((q) => PERMISSIONS[q].label).join(', ')}.` : '')
  }

  async function save() {
    setPending(true)
    const allow = PERMISSION_ORDER.filter((p) => staged[p] === 'allow')
    const deny = PERMISSION_ORDER.filter((p) => staged[p] === 'deny')
    const { error } = await createClient().rpc('set_person_permissions', { p_user: person.id, p_allow: allow, p_deny: deny })
    setPending(false)
    setConfirmLines([])
    if (error) return toast.error(error.message)
    toast.success(`Saved ${person.full_name}’s permissions`)
    setNote('')
    router.refresh()
  }
  function onSave() {
    const lines = changed.filter((p) => p.startsWith('money.')).flatMap((p) => {
      const was = effectiveRow(base, role, overrides, p).on
      const now = effectiveRow(base, role, staged, p).on
      return was === now ? [] : [moneyLine(person.full_name, p, now)]
    })
    if (lines.length) setConfirmLines(lines)
    else void save()
  }

  return (
    <StudioCard title="Permissions">
      {self && <p className={`${CARD_BODY} border-b border-line2 text-sm text-ink-muted max-sm:text-base`}>Ask another admin to change your own permissions.</p>}
      {AREAS.map((area) => (
        <div key={area.id}>
          <p className="border-b border-line2 bg-sunken/50 px-4 py-1.5 text-[11px] font-semibold tracking-[.06em] text-ink-muted uppercase max-sm:text-sm">{area.label}</p>
          <ul className={CARD_ROWS}>
            {PERMISSION_ORDER.filter((p) => PERMISSIONS[p].area === area.id).map((p) => {
              const row = effectiveRow(base, role, staged, p)
              const locked = lockReason(base, p)
              const state = row.source === 'locked' ? 'Never' : row.on ? (row.source === 'allow' ? `✓ Allowed for ${first}` : '✓ From role')
                : row.source === 'deny' ? `Denied for ${first}` : row.source === 'needs' ? `Off: needs ${row.needs!.map((q) => PERMISSIONS[q].label).join(', ')}` : 'Off (role)'
              const current = staged[p] ?? 'role'
              return (
                <li key={p} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5">
                  <div className="min-w-0 flex-1 basis-56">
                    <p className="text-sm font-medium text-ink max-sm:text-base">{PERMISSIONS[p].label}</p>
                    <p className="text-xs text-ink-muted max-sm:text-base">
                      <span className={row.on ? 'font-medium text-[#1c7a4a]' : undefined}>{state}</span>
                      {staged[p] && !locked && <> · Role ({roleName}) says: {role.has(p) ? 'yes' : 'no'}</>}
                    </p>
                  </div>
                  {locked ? (
                    <p className="flex items-center gap-1.5 text-xs text-ink-muted max-sm:basis-full max-sm:text-base"><Lock className="size-3.5 shrink-0" aria-hidden />{locked}</p>
                  ) : (
                    <div role="radiogroup" aria-label={PERMISSIONS[p].label} className={cn(SEG, 'max-sm:grid max-sm:basis-full max-sm:grid-cols-3')}>
                      {SEG_OPTS.map((o) => (
                        <button key={o.value} type="button" role="radio" aria-checked={current === o.value} disabled={self || pending}
                          className={cn(SEG_TAB, 'min-h-11 justify-center aria-checked:bg-surface aria-checked:text-ink aria-checked:shadow-card')}
                          onClick={() => set(p, o.value === 'role' ? undefined : o.value)}>
                          {o.label}
                        </button>
                      ))}
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
          {area.note && <p className="border-t border-line2 px-4 py-2 text-xs text-ink-muted max-sm:text-base">{area.note}</p>}
        </div>
      ))}
      {changed.length > 0 && (
        <div className="p-3">
          <SaveBar pending={pending}
            summary={`${person.full_name}: ${changed.map((p) => `${PERMISSIONS[p].label} → ${staged[p] === 'allow' ? 'Allow' : staged[p] === 'deny' ? 'Deny' : 'Role default'}`).join('; ')}${note ? `. ${note}` : ''}`}
            onDiscard={() => { setStaged(overrides); setNote('') }} onSave={onSave} />
        </div>
      )}
      <MoneyConfirm lines={confirmLines} pending={pending} onCancel={() => setConfirmLines([])} onConfirm={save} />
    </StudioCard>
  )
}
