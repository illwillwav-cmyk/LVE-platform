import type { SupabaseClient } from '@supabase/supabase-js'
import { cookies } from 'next/headers'
import { cache } from 'react'
import { accessRemoved, getSessionRole } from '@/lib/auth'
import type { Database } from '@/lib/database.types'
import type { Permission } from '@/lib/permissions'
import { createAdminClient } from '@/lib/supabase/admin'
import { readOnlyMessage } from '@/lib/supabase/read-only'

/** Office only: the person an office user is viewing the field or tech screens as (a session cookie). */
export const VIEW_AS_COOKIE = 'lve_view_as'

export type ViewAs = { id: string; name: string; role: 'supervisor' | 'tech' }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// Only the auth server knows a removed person (their login is banned); the secret key reads it, server side only.
async function bannedUntilFromAuth(id: string): Promise<string | null | undefined> {
  const { data, error } = await createAdminClient().auth.admin.getUserById(id)
  if (error) throw new Error(`Access lookup failed: ${error.message}`)
  return data.user?.banned_until
}

/** The person `id` names when an office user may view as them: an active supervisor or tech. Otherwise null. */
export async function viewAsPerson(supabase: SupabaseClient<Database>, id: string,
  bannedUntil: (id: string) => Promise<string | null | undefined> = bannedUntilFromAuth): Promise<ViewAs | null> {
  if (!UUID.test(id)) return null
  const { data, error } = await supabase.from('profiles').select('id, full_name, role').eq('id', id).maybeSingle()
  if (error || !data || (data.role !== 'supervisor' && data.role !== 'tech')) return null
  if (accessRemoved(await bannedUntil(id))) return null
  return { id: data.id, name: data.full_name, role: data.role }
}

/** Who the signed-in office user is viewing as, from the cookie; null for anyone else or a name that no longer qualifies. */
export async function readViewAs(jar: { get(name: string): { value: string } | undefined },
  session: { supabase: SupabaseClient<Database>; role: string | null } | null,
  bannedUntil?: (id: string) => Promise<string | null | undefined>): Promise<ViewAs | null> {
  const id = jar.get(VIEW_AS_COOKIE)?.value
  if (!id || session?.role !== 'office') return null
  return viewAsPerson(session.supabase, id, bannedUntil)
}

/** This request's View as (layouts and pages share one lookup). */
export const currentViewAs = cache(async () => {
  const jar = await cookies()
  return jar.get(VIEW_AS_COOKIE) ? readViewAs(jar, await getSessionRole()) : null   // no cookie: no session lookup
})

/** Server actions and vault writes: refused while the office user is viewing as someone (View as is read only). */
export async function viewingAsRefusal(): Promise<{ ok: false; message: string } | null> {
  const viewAs = await currentViewAs()
  return viewAs ? { ok: false, message: readOnlyMessage(viewAs.name) } : null
}

/** The permission set the screens follow: the viewed person's while viewing as (the viewer's own login still does every
 *  read, so data never exceeds the viewer's), else your own. `hidden`: what the viewed person has and the viewer lacks. */
export async function screenPerms(session: { supabase: SupabaseClient<Database>; perms: ReadonlySet<Permission> }, viewAs: ViewAs | null):
  Promise<{ perms: Permission[]; hidden: Permission[] }> {
  if (!viewAs) return { perms: [...session.perms], hidden: [] }
  const { data, error } = await session.supabase.rpc('effective_permissions', { p_user: viewAs.id })
  if (error) throw new Error(`Permission lookup failed: ${error.message}`)
  const perms = data ?? []
  return { perms, hidden: perms.filter((p) => !session.perms.has(p)) }
}
