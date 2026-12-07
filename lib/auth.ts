import type { SupabaseClient } from '@supabase/supabase-js'
import { cache } from 'react'
import type { Database } from '@/lib/database.types'
import type { Permission } from '@/lib/permissions'
import { createClient } from '@/lib/supabase/server'

export class ForbiddenError extends Error {
  constructor(message = 'Forbidden') {
    super(message)
    this.name = 'ForbiddenError'
  }
}

/** Current user's id and role, or null when there is no session. Once per request: layouts and pages share the answer. */
export const getSessionRole = cache(async () => {
  const supabase = await createClient()
  // getUser, not getClaims: only the auth server knows a person's access was removed (banned) while their
  // token is still unexpired, and it then answers with an error, which is treated as signed out.
  // The token's id (checked locally) lets the role lookup run alongside getUser: one round trip to the database's
  // region instead of two. Nothing is returned unless getUser agrees it is the same, still-allowed person.
  const sub = (await supabase.auth.getClaims()).data?.claims.sub
  if (!sub) return null
  const [{ data }, { data: profile, error }, mine] = await Promise.all([
    supabase.auth.getUser(),
    supabase.from('profiles').select('role').eq('id', sub).maybeSingle(),
    supabase.rpc('my_permissions'),
  ])
  const userId = data?.user?.id
  // Someone still on the starting password the office gave them may only choose their own (the proxy sends their
  // pages to /auth/set-password); every helper here treats them as signed out, so actions and routes refuse them.
  if (!userId || userId !== sub || data.user?.app_metadata?.must_change_password) return null
  // A failed lookup must surface, not demote an office user to "no access"; a missing row is just no role.
  if (error) throw new Error(`Profile lookup failed: ${error.message}`)
  if (mine.error) throw new Error(`Permission lookup failed: ${mine.error.message}`)
  // The database decides every read and write (private.can); this set only hides what the person can't use.
  return { supabase, userId, role: profile?.role ?? null, perms: new Set<Permission>(mine.data ?? []) }
})

export type Role = 'office' | 'supervisor' | 'tech'

/** Where a signed-in user belongs: the office app, the supervisor's field app, the tech's own screens, or nowhere yet. */
export function homeFor(role: Role | null): '/' | '/field' | '/my' | '/no-access' {
  return role === 'office' ? '/' : role === 'supervisor' ? '/field' : role === 'tech' ? '/my' : '/no-access'
}

/** Where sign-in and the office home send someone: office users in field mode land in the field app. */
export function landingFor(role: Role | null, mode: 'field' | 'office'): '/' | '/field' | '/my' | '/no-access' {
  return role === 'office' && mode === 'field' ? '/field' : homeFor(role)
}

export async function requireOffice(): Promise<{ supabase: SupabaseClient<Database>; userId: string }> {
  const session = await getSessionRole()
  if (!session || session.role !== 'office') throw new ForbiddenError()
  return { supabase: session.supabase, userId: session.userId }
}

/** An office-app user holding `perm` (office pages live under (app), so the base matters too). Everything not in the
 *  permission catalog stays requireOffice. */
export async function requirePerm(perm: Permission): Promise<{ supabase: SupabaseClient<Database>; userId: string; perms: Set<Permission> }> {
  const session = await getSessionRole()
  if (!session || session.role !== 'office' || !session.perms.has(perm)) throw new ForbiddenError()
  return { supabase: session.supabase, userId: session.userId, perms: session.perms }
}

/** Office or supervisor holding See costs (by default both, as before). requireOffice still guards every office-only write. */
export async function requirePrices(): Promise<{ supabase: SupabaseClient<Database>; userId: string; role: 'office' | 'supervisor' }> {
  const session = await getSessionRole()
  if (!session || (session.role !== 'office' && session.role !== 'supervisor') || !session.perms.has('money.costs')) throw new ForbiddenError()
  return { supabase: session.supabase, userId: session.userId, role: session.role }
}

/** Whether a person's access was removed in Settings: their login is banned until a time still ahead. */
export function accessRemoved(bannedUntil: string | null | undefined, now = new Date()): boolean {
  return !!bannedUntil && Date.parse(bannedUntil) > now.getTime()
}
