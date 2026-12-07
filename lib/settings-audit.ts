// The access history lines (settings_audit), for the Roles page and a person's History card. Crew-safe, no money.
import { PHOENIX } from '@/lib/az-clock'
import type { Database } from '@/lib/database.types'
import { BASE_LABEL, PERMISSIONS, type Base, type Permission } from '@/lib/permissions'

export type AuditRow = Pick<Database['public']['Tables']['settings_audit']['Row'], 'id' | 'created_at' | 'area' | 'actor_id' | 'actor_name' | 'role_id' | 'user_id' | 'perm' | 'old' | 'new'>
export const AUDIT_COLUMNS = 'id, created_at, area, actor_id, actor_name, role_id, user_id, perm, old, new'

type J = Record<string, unknown> | null
const obj = (v: unknown): J => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null)

/** One plain sentence. `names`: people and roles by id. The actor is named from their current profile (a stored name
 *  could have been typed by anyone); the stored name is only the fallback for someone since deleted. */
export function auditLine(r: AuditRow, names: { people: ReadonlyMap<string, string>; roles: ReadonlyMap<string, string> }): string {
  const who = (r.actor_id && names.people.get(r.actor_id)) || r.actor_name || 'LVE'
  const person = (r.user_id && names.people.get(r.user_id)) || 'someone'
  const old = obj(r.old)
  const now = obj(r.new)
  const label = r.perm ? `“${PERMISSIONS[r.perm as Permission]?.label ?? r.perm}”` : ''
  const roleName = (j: J) => String(j?.name ?? (r.role_id && names.roles.get(r.role_id)) ?? 'a role')
  switch (r.area) {
    case 'role':
      if (!old) return `${who} made the role ${roleName(now)} (${BASE_LABEL[now?.base as Base] ?? 'unknown app'})`
      if (!now) return `${who} deleted the role ${roleName(old)}`
      return `${who} renamed ${roleName(old)} to ${roleName(now)}`
    case 'role_permission': {
      const role = (r.role_id && names.roles.get(r.role_id)) || 'a deleted role'
      return now?.on ? `${who} gave ${role} ${label}` : `${who} took ${label} from ${role}`
    }
    case 'person_role':
      return old ? `${who} moved ${person} to ${roleName(now)} (was ${roleName(old)})` : `${who} added ${person} as ${roleName(now)}`
    case 'person_permission':
      if (!now) return `${who} cleared ${person}’s ${old?.allowed ? 'Allow' : 'Deny'} on ${label}`
      return `${who} ${now.allowed ? 'allowed' : 'denied'} ${person} ${label}`
    case 'access':
      if (now?.event === 'password_reset') return `${who} reset ${person}’s password`
      if (now?.event === 'devices_removed') return `${who} removed ${person}’s Face ID devices`
      return now?.removed ? `${who} removed ${person}’s access` : `${who} restored ${person}’s access`
    case 'name':
      return `${who} renamed ${String(old?.full_name || 'someone')} to ${String(now?.full_name || 'no name')}`
    case 'field_rules':
      return `${who} changed the field rules`
    default:
      return `${who} changed ${r.area}`
  }
}

export const auditWhen = (iso: string) =>
  new Date(iso).toLocaleString('en-US', { timeZone: PHOENIX, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
