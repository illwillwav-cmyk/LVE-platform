import { notFound, redirect } from 'next/navigation'
import { NoAccess } from '@/components/settings/no-access'
import { AccessCard, type RoleOption } from '@/components/settings/people'
import { PermissionsCard, RoleCard } from '@/components/settings/person'
import { CARD_ROW, CARD_ROWS, EmptyState, PageHead, StudioCard } from '@/components/ui/studio-page'
import { accessRemoved, getSessionRole, requireOffice } from '@/lib/auth'
import { BASE_LABEL, type Override, type Permission } from '@/lib/permissions'
import { AUDIT_COLUMNS, auditLine, auditWhen, type AuditRow } from '@/lib/settings-audit'
import { createAdminClient } from '@/lib/supabase/admin'
import { currentViewAs } from '@/lib/view-as'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export default async function PersonSettings({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  await requireOffice()
  const [session, viewAs] = await Promise.all([getSessionRole(), currentViewAs()])
  if (viewAs) redirect('/settings')
  if (!session?.perms.has('people.manage')) return <><PageHead eyebrow="Person" title="Settings" /><NoAccess what="People" /></>
  if (!UUID.test(id)) notFound()
  const db = session.supabase
  const admin = createAdminClient()
  const [profile, roles, rolePerms, overrides, history, user, keys, everyone] = await Promise.all([
    db.from('profiles').select('id, full_name, role, role_id').eq('id', id).maybeSingle(),
    db.from('roles').select('id, name, base, built_in').order('name'),
    db.from('role_permissions').select('role_id, perm'),
    db.from('person_permissions').select('perm, allowed').eq('user_id', id),
    db.from('settings_audit').select(AUDIT_COLUMNS).eq('user_id', id).order('created_at', { ascending: false }).limit(30),
    admin.auth.admin.getUserById(id),
    admin.from('webauthn_credentials').select('id').eq('user_id', id),
    db.from('profiles').select('id, full_name'),   // the history's actors, by their names now
  ])
  for (const r of [profile, roles, rolePerms, overrides, history, keys, everyone]) if (r.error) throw new Error(r.error.message)
  if (!profile.data) notFound()
  const p = profile.data
  const roleList = (roles.data ?? []) as RoleOption[]
  const role = roleList.find((r) => r.id === p.role_id) ?? roleList.find((r) => r.built_in && r.base === p.role)
  const self = p.id === session.userId
  const own: Partial<Record<Permission, Override>> = Object.fromEntries((overrides.data ?? []).map((o) => [o.perm, o.allowed ? 'allow' : 'deny']))
  const names = { people: new Map((everyone.data ?? []).map((x) => [x.id, x.full_name])), roles: new Map(roleList.map((r) => [r.id, r.name])) }
  return (
    <>
      <PageHead eyebrow="Person" title={p.full_name || 'No name'}
        meta={<><span className="break-all">{user.data.user?.email}</span><span>{BASE_LABEL[p.role]}</span></>} />
      <RoleCard person={p} roles={roleList} overrides={Object.keys(own) as Permission[]} self={self} />
      <AccessCard person={{ id: p.id, full_name: p.full_name, removed: accessRemoved(user.data.user?.banned_until), devices: keys.data?.length ?? 0 }} self={self} />
      <PermissionsCard person={p} base={p.role} roleName={role?.name ?? 'none'} self={self} overrides={own}
        rolePerms={(rolePerms.data ?? []).filter((r) => r.role_id === role?.id).map((r) => r.perm)} />
      <StudioCard title="History" count={history.data?.length}>
        {history.data?.length ? (
          <ul className={CARD_ROWS}>
            {(history.data as AuditRow[]).map((h) => (
              <li key={h.id} className={`${CARD_ROW} flex-wrap text-sm max-sm:text-base`}>
                <span className="w-32 shrink-0 text-ink-muted tabular-nums">{auditWhen(h.created_at)}</span>
                <span className="min-w-0 flex-1 break-words text-ink">{auditLine(h, names)}</span>
              </li>
            ))}
          </ul>
        ) : <EmptyState>No role, permission or access changes yet.</EmptyState>}
      </StudioCard>
    </>
  )
}
