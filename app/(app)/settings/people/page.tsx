import { redirect } from 'next/navigation'
import { NoAccess } from '@/components/settings/no-access'
import { AddPersonCard, PeopleList, type RoleOption } from '@/components/settings/people'
import { accessRemoved, getSessionRole, requireOffice } from '@/lib/auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { currentViewAs } from '@/lib/view-as'

export default async function PeopleSettings() {
  await requireOffice()
  const [session, viewAs] = await Promise.all([getSessionRole(), currentViewAs()])
  if (viewAs) redirect('/settings')   // View as is read only: no person editors
  if (!session?.perms.has('people.manage')) return <NoAccess what="People" />
  const db = session.supabase
  const admin = createAdminClient()
  const [profiles, roles, overrides, auth, keys] = await Promise.all([
    db.from('profiles').select('id, full_name, role_id').order('full_name'),
    db.from('roles').select('id, name, base, built_in').order('name'),
    db.from('person_permissions').select('user_id'),
    // shortcut: one page of 1000 logins, enough for this company; page through listUsers if it ever grows past that
    admin.auth.admin.listUsers({ perPage: 1000 }),
    admin.from('webauthn_credentials').select('user_id'),   // Face ID devices: no client can read that table
  ])
  for (const r of [profiles, roles, overrides, auth, keys]) if (r.error) throw new Error(r.error.message)
  const byId = new Map((roles.data ?? []).map((r) => [r.id, r as RoleOption]))
  const users = new Map((auth.data.users ?? []).map((u) => [u.id, u]))
  const count = (rows: { user_id: string }[] | null, id: string) => (rows ?? []).filter((k) => k.user_id === id).length
  const people = (profiles.data ?? []).map((p) => ({
    id: p.id, full_name: p.full_name, email: users.get(p.id)?.email ?? '', role: byId.get(p.role_id ?? '') ?? null,
    removed: accessRemoved(users.get(p.id)?.banned_until), devices: count(keys.data, p.id), overrides: count(overrides.data, p.id),
  }))
  return (
    <>
      <PeopleList people={people} />
      <AddPersonCard roles={(roles.data ?? []) as RoleOption[]} />
    </>
  )
}
