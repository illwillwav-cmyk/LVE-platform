// Server only (the secret key).
import { accessRemoved } from '@/lib/auth'
import { createAdminClient } from '@/lib/supabase/admin'

/** Who can manage people (for the "Ask …" line), decided by profile id as private.has_perm does: an Allow override,
 *  else the person's role (their base's built-in role when role_id is missing); removed logins left out. Names only. */
export async function managerNames(): Promise<string[]> {
  const admin = createAdminClient()
  const [profiles, overrides, rolePerms, roles, users] = await Promise.all([
    admin.from('profiles').select('id, full_name, role, role_id').eq('role', 'office'),
    admin.from('person_permissions').select('user_id, allowed').eq('perm', 'people.manage'),
    admin.from('role_permissions').select('role_id').eq('perm', 'people.manage'),
    admin.from('roles').select('id, base, built_in'),
    admin.auth.admin.listUsers({ perPage: 1000 }),
  ])
  if (profiles.error || overrides.error || rolePerms.error || roles.error || users.error) return []
  const allow = new Map(overrides.data.map((o) => [o.user_id, o.allowed]))
  const roleHas = new Set(rolePerms.data.map((r) => r.role_id))
  const officeRoles = new Set(roles.data.filter((r) => r.base === 'office').map((r) => r.id))
  const builtIn = roles.data.find((r) => r.built_in && r.base === 'office')?.id ?? ''
  const removed = new Set(users.data.users.filter((u) => accessRemoved(u.banned_until)).map((u) => u.id))
  return profiles.data
    .filter((p) => !removed.has(p.id) && (allow.get(p.id) ?? roleHas.has(p.role_id && officeRoles.has(p.role_id) ? p.role_id : builtIn)))
    .map((p) => p.full_name).sort()
}
