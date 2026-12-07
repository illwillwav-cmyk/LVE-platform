'use client'

import { cn } from 'cn'
import { Info, Lock, MoreHorizontal, Plus } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { toast } from 'sonner'
import { MoneyConfirm, moneyLine, SaveBar } from '@/components/settings/person'
import { SELECT } from '@/components/settings/people'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { CARD_BODY, CARD_PILL, CARD_ROWS, SEG, SEG_TAB, StudioCard } from '@/components/ui/studio-page'
import { AREAS, BASE_LABEL, lockReason, PERMISSION_ORDER, PERMISSIONS, withoutDependents, withRequirements, type Base, type Permission } from '@/lib/permissions'
import { createClient } from '@/lib/supabase/client'

export type MatrixRole = { id: string; name: string; base: Base; built_in: boolean; people: number; perms: Permission[] }

const label = (p: Permission) => PERMISSIONS[p].label
const people = (n: number) => `${n} ${n === 1 ? 'person' : 'people'}`
const BOX = 'size-5 accent-navy disabled:opacity-50'
const HIT = 'inline-grid size-11 place-items-center rounded-lg hover:bg-sunken/70'
const APPS: { base: Base; title: string; text: string }[] = [
  { base: 'office', title: 'Office app', text: 'Full office screens; can be given money.' },
  { base: 'supervisor', title: 'Field app', text: 'Supervisor screens; costs only.' },
  { base: 'tech', title: 'Tech app', text: 'Crew screens; no money, no switches.' },
]

/** Roles & permissions: the matrix (a role picker and its checklist on a phone), staged, saved per changed role. */
export function RolesMatrix({ roles }: { roles: MatrixRole[] }) {
  const router = useRouter()
  const saved = Object.fromEntries(roles.map((r) => [r.id, new Set(r.perms)]))
  // Only the roles changed here; every other role shows what is saved (so a role added since appears as it is).
  const [edits, setEdits] = useState<Record<string, Set<Permission>>>({})
  const cur = (id: string) => edits[id] ?? saved[id]
  const [note, setNote] = useState('')
  const [pending, setPending] = useState(false)
  const [confirmLines, setConfirmLines] = useState<string[]>([])
  const [phoneRole, setPhoneRole] = useState(roles[0]?.id)
  const [dialog, setDialog] = useState<{ kind: 'add'; copyFrom?: MatrixRole } | { kind: 'rename' | 'delete'; role: MatrixRole } | null>(null)

  const diff = (r: MatrixRole) => {
    const before = saved[r.id], after = cur(r.id)
    return { on: PERMISSION_ORDER.filter((p) => after.has(p) && !before.has(p)), off: PERMISSION_ORDER.filter((p) => before.has(p) && !after.has(p)) }
  }
  const changedRoles = roles.filter((r) => { const d = diff(r); return d.on.length + d.off.length > 0 })
  const summary = changedRoles.map((r) => { const d = diff(r); return `${r.name}: ${[...d.on.map((p) => `+ ${label(p)}`), ...d.off.map((p) => `− ${label(p)}`)].join(', ')}` }).join('; ')

  function toggle(r: MatrixRole, p: Permission, on: boolean) {
    const current = new Set(cur(r.id))
    if (on) current.add(p)
    else current.delete(p)
    let next: Set<Permission>, moved: Permission[]
    if (on) ({ set: next, added: moved } = withRequirements(current))
    else ({ set: next, dropped: moved } = withoutDependents(current))
    setEdits({ ...edits, [r.id]: next })
    setNote(moved.length ? `${on ? 'Also turns on' : 'Also turns off'} ${moved.map(label).join(', ')}.` : '')
  }

  async function save() {
    setPending(true)
    const db = createClient()
    for (const r of changedRoles) {
      const { error } = await db.rpc('set_role_permissions', { p_role: r.id, p_perms: PERMISSION_ORDER.filter((p) => cur(r.id).has(p)) })
      if (error) {
        setPending(false)
        setConfirmLines([])
        return toast.error(`${r.name}: ${error.message}`)
      }
    }
    setPending(false)
    setConfirmLines([])
    setNote('')
    setEdits({})
    toast.success('Saved')
    router.refresh()
  }
  function onSave() {
    const lines = changedRoles.flatMap((r) => {
      const d = diff(r)
      return [...d.on, ...d.off].filter((p) => p.startsWith('money.')).map((p) => moneyLine(`${r.name} (${people(r.people)})`, p, d.on.includes(p)))
    })
    if (lines.length) setConfirmLines(lines)
    else void save()
  }

  const cell = (r: MatrixRole, p: Permission) => {
    const locked = lockReason(r.base, p)
    if (r.base === 'tech') return <span className="text-ink-muted" title="Tech app: crew basics only" aria-label="Tech app: crew basics only">—</span>
    if (locked) return <span className={HIT} title={locked} aria-label={locked}><Lock className="size-4 text-ink-muted" aria-hidden /></span>
    return (
      <label className={cn(HIT, 'cursor-pointer')}>
        <input type="checkbox" className={BOX} checked={cur(r.id).has(p)} disabled={pending}
          aria-label={`${r.name}: ${label(p)}`} onChange={(e) => toggle(r, p, e.target.checked)} />
      </label>
    )
  }

  const menu = (r: MatrixRole) => (
    <DropdownMenu>
      <DropdownMenuTrigger aria-label={`${r.name} role actions`} className={HIT}><MoreHorizontal className="size-4" aria-hidden /></DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuItem className="min-h-11" onClick={() => setDialog({ kind: 'rename', role: r })}>Rename</DropdownMenuItem>
        <DropdownMenuItem className="min-h-11" onClick={() => setDialog({ kind: 'add', copyFrom: r })}>Copy into a new role</DropdownMenuItem>
        <DropdownMenuItem className="min-h-11" disabled={r.built_in || r.people > 0} onClick={() => setDialog({ kind: 'delete', role: r })}>
          {r.built_in ? 'Delete (built-in roles stay)' : r.people > 0 ? `Delete (move its ${people(r.people)} first)` : 'Delete'}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )

  const phone = roles.find((r) => r.id === phoneRole) ?? roles[0]
  return (
    <>
      <StudioCard title="Roles & permissions" actions={
        <Button size="sm" className="max-lg:min-h-11 pointer-coarse:min-h-11" disabled={pending} onClick={() => setDialog({ kind: 'add' })}>
          <Plus aria-hidden />Add role
        </Button>}>
        <p className={`${CARD_BODY} border-b border-line2 text-sm text-ink2 max-sm:text-base`}>
          Permissions switch only the areas below; everything else follows the role&apos;s app (Office, Field or Tech).
        </p>

        {/* sm and up: the matrix. The first column sticks; role columns scroll inside the card, never the page. */}
        <div className="hidden overflow-x-auto sm:block">
          <table className="w-max min-w-full border-collapse text-[13px]">
            <thead>
              <tr>
                <th className="sticky left-0 z-[1] w-[200px] min-w-[200px] border-b border-line bg-surface lg:w-[260px] lg:min-w-[260px]" />
                {roles.map((r) => (
                  <th key={r.id} scope="col" className="w-28 min-w-28 border-b border-line px-1 py-2 text-center align-bottom font-medium">
                    <span className="block truncate font-semibold text-ink" title={r.name}>{r.name}</span>
                    <span className={cn(CARD_PILL, 'mt-1 inline-block')}>{BASE_LABEL[r.base].replace(' app', '')} · {r.people}</span>
                    {r.base === 'tech' && <span className="mt-1 block text-[11px] font-normal text-ink-muted">Tech app: crew basics only</span>}
                    <span className="mt-0.5 flex justify-center">{menu(r)}</span>
                  </th>
                ))}
              </tr>
            </thead>
            {AREAS.map((a) => (
              <tbody key={a.id}>
                <tr><th colSpan={roles.length + 1} scope="colgroup" className="sticky left-0 border-b border-line2 bg-sunken/60 px-4 py-1.5 text-left text-[11px] font-semibold tracking-[.06em] text-ink-muted uppercase">{a.label}</th></tr>
                {PERMISSION_ORDER.filter((p) => PERMISSIONS[p].area === a.id).map((p) => (
                  <tr key={p}>
                    <th scope="row" className="sticky left-0 z-[1] border-b border-line2 bg-surface px-4 py-1 text-left font-medium text-ink">
                      <span className="block">{label(p)}</span>
                    </th>
                    {roles.map((r) => (
                      <td key={r.id} className="border-b border-line2 text-center">
                        <span className="inline-flex items-center">
                          {cell(r, p)}
                          {p === 'money.costs' && r.base === 'supervisor' && (
                            <Info className="size-3.5 text-ink-muted" aria-label="Material costs on active jobs, in the field app"><title>Material costs on active jobs, in the field app</title></Info>
                          )}
                        </span>
                      </td>
                    ))}
                  </tr>
                ))}
                {a.note && <tr><td colSpan={roles.length + 1} className="sticky left-0 border-b border-line2 px-4 py-1.5 text-xs text-ink-muted">{a.note}</td></tr>}
              </tbody>
            ))}
          </table>
        </div>

        {/* a phone: pick a role, then its checklist */}
        {phone && (
          <div className="sm:hidden">
            <div role="tablist" aria-label="Role" className={cn(SEG, 'mx-4 mt-3 flex max-w-[calc(100%-2rem)] overflow-x-auto')}>
              {roles.map((r) => (
                <button key={r.id} type="button" role="tab" aria-selected={r.id === phone.id} className={cn(SEG_TAB, 'min-h-11 shrink-0')} onClick={() => setPhoneRole(r.id)}>{r.name}</button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2 border-b border-line2 px-4 py-3 text-base">
              <span className="min-w-0 flex-1">{BASE_LABEL[phone.base]} · {people(phone.people)}</span>
              {menu(phone)}
            </div>
            {AREAS.map((a) => (
              <div key={a.id}>
                <p className="border-b border-line2 bg-sunken/60 px-4 py-1.5 text-sm font-semibold tracking-[.06em] text-ink-muted uppercase">{a.label}</p>
                <ul className={CARD_ROWS}>
                  {PERMISSION_ORDER.filter((p) => PERMISSIONS[p].area === a.id).map((p) => {
                    const locked = lockReason(phone.base, p)
                    return (
                      <li key={p}>
                        <label className="flex min-h-[52px] items-center gap-3 px-4 py-2">
                          <span className="min-w-0 flex-1">
                            <span className="block text-base font-medium text-ink">{label(p)}</span>
                            <span className="block text-base text-ink-muted">{locked ?? PERMISSIONS[p].help}</span>
                          </span>
                          {locked ? <Lock className="size-5 shrink-0 text-ink-muted" aria-hidden /> : (
                            <span className="grid size-11 shrink-0 place-items-center">
                              <input type="checkbox" role="switch" className={BOX} checked={cur(phone.id).has(p)} disabled={pending}
                                aria-label={`${phone.name}: ${label(p)}`} onChange={(e) => toggle(phone, p, e.target.checked)} />
                            </span>
                          )}
                        </label>
                      </li>
                    )
                  })}
                </ul>
                {a.note && <p className="border-b border-line2 px-4 py-2 text-base text-ink-muted">{a.note}</p>}
              </div>
            ))}
          </div>
        )}
      </StudioCard>

      {changedRoles.length > 0 && (
        <SaveBar pending={pending} summary={`${summary}${note ? `. ${note}` : ''}`}
          onDiscard={() => { setEdits({}); setNote('') }} onSave={onSave} />
      )}
      <MoneyConfirm lines={confirmLines} pending={pending} onCancel={() => setConfirmLines([])} onConfirm={save} />
      <RoleDialog dialog={dialog} roles={roles} onClose={() => setDialog(null)} />
    </>
  )
}

function RoleDialog({ dialog, roles, onClose }: {
  dialog: { kind: 'add'; copyFrom?: MatrixRole } | { kind: 'rename' | 'delete'; role: MatrixRole } | null; roles: MatrixRole[]; onClose: () => void
}) {
  const router = useRouter()
  const [pending, setPending] = useState(false)
  const [base, setBase] = useState<Base>('office')
  const [open, setOpen] = useState<typeof dialog>(null)
  // Reset the form each time a dialog opens (the copy source picks the app).
  if (dialog !== open) {
    setOpen(dialog)
    if (dialog?.kind === 'add') setBase(dialog.copyFrom?.base ?? 'office')
  }

  async function run(fn: () => PromiseLike<{ error: { message: string } | null }>, done: string) {
    setPending(true)
    const { error } = await fn()
    setPending(false)
    if (error) return toast.error(error.message)
    toast.success(done)
    onClose()
    router.refresh()
  }
  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    const name = String(form.get('name') ?? '').trim()
    const db = createClient()
    if (dialog?.kind === 'rename') return run(() => db.rpc('save_role', { p_id: dialog.role.id, p_name: name }), `Renamed to ${name}`)
    if (dialog?.kind === 'delete') return run(() => db.rpc('delete_role', { p_id: dialog.role.id }), `Deleted ${dialog.role.name}`)
    const copy = String(form.get('copy') ?? '')
    return run(() => db.rpc('save_role', { p_name: name, p_base: base, ...(copy && { p_copy_from: copy }) }), `Added ${name}`)
  }

  const title = dialog?.kind === 'rename' ? `Rename ${dialog.role.name}` : dialog?.kind === 'delete' ? `Delete ${dialog.role.name}?` : 'Add role'
  return (
    <Dialog open={!!dialog} onOpenChange={(o) => !o && !pending && onClose()}>
      <DialogContent>
        <form onSubmit={submit} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            {dialog?.kind === 'delete' && <DialogDescription>No one is on this role. Its checklist is deleted with it.</DialogDescription>}
          </DialogHeader>
          {dialog?.kind !== 'delete' && (
            <div className="flex flex-col gap-2">
              <Label htmlFor="role-name">Name</Label>
              <Input id="role-name" name="name" required maxLength={40} autoComplete="off"
                defaultValue={dialog?.kind === 'rename' ? dialog.role.name : dialog?.kind === 'add' && dialog.copyFrom ? `${dialog.copyFrom.name} copy` : ''} />
            </div>
          )}
          {dialog?.kind === 'add' && (
            <>
              <fieldset className="flex flex-col gap-2">
                <legend className="mb-2 text-sm font-medium max-sm:text-base">App</legend>
                {APPS.map((a) => (
                  <label key={a.base} className={cn('flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border border-line p-3', base === a.base && 'border-[#b9c7e8] bg-navy-50')}>
                    <input type="radio" name="base" value={a.base} checked={base === a.base} onChange={() => setBase(a.base)} className="mt-0.5 size-5" />
                    <span className="text-sm max-sm:text-base"><b className="text-ink">{a.title}:</b> {a.text}</span>
                  </label>
                ))}
              </fieldset>
              <div className="flex flex-col gap-2">
                <Label htmlFor="role-copy">Start from</Label>
                <select id="role-copy" name="copy" className={SELECT} defaultValue={dialog.copyFrom?.id ?? ''}>
                  <option value="">Nothing ticked</option>
                  {roles.map((r) => <option key={r.id} value={r.id}>A copy of {r.name}</option>)}
                </select>
                <p className="text-xs text-ink-muted max-sm:text-base">Only what the new role&apos;s app can have is copied. The app never changes later.</p>
              </div>
            </>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={pending} onClick={onClose}>Cancel</Button>
            <Button type="submit" variant={dialog?.kind === 'delete' ? 'destructive' : 'default'} disabled={pending}>
              {pending ? 'Saving…' : dialog?.kind === 'delete' ? 'Delete role' : dialog?.kind === 'rename' ? 'Rename' : 'Add role'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
