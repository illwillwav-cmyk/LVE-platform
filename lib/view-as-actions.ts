'use server'

import { cookies } from 'next/headers'
import { accessRemoved, getSessionRole } from '@/lib/auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { VIEW_AS_COOKIE, viewAsPerson, type ViewAs } from '@/lib/view-as'

/** Office only: start viewing as an active supervisor or tech (id), or stop (null). Returns where to go next. */
export async function setViewAs(id: string | null): Promise<{ ok: true; to: '/field' | '/my' } | { ok: false; message: string }> {
  const session = await getSessionRole()
  if (session?.role !== 'office') return { ok: false, message: 'Only office users can view as someone.' }
  const jar = await cookies()
  if (id === null) {
    jar.delete(VIEW_AS_COOKIE)
    return { ok: true, to: '/field' }
  }
  const person = await viewAsPerson(session.supabase, id)
  if (!person) return { ok: false, message: 'That person is not an active supervisor or tech.' }
  // A session cookie: closing the browser ends View as.
  jar.set(VIEW_AS_COOKIE, person.id, { path: '/', sameSite: 'lax', httpOnly: true })
  return { ok: true, to: person.role === 'tech' ? '/my' : '/field' }
}

/** Office only: the active supervisors and techs the View as picker lists. */
export async function viewAsPeople(): Promise<ViewAs[]> {
  const session = await getSessionRole()
  if (session?.role !== 'office') return []
  const { data, error } = await session.supabase.from('profiles').select('id, full_name, role').in('role', ['supervisor', 'tech']).order('full_name')
  if (error) throw new Error(error.message)
  // shortcut: one page of 1000 logins (as Settings does); page through listUsers if the company ever grows past that
  const { data: auth, error: authError } = await createAdminClient().auth.admin.listUsers({ perPage: 1000 })
  if (authError) throw new Error(authError.message)
  const removed = new Set(auth.users.filter((u) => accessRemoved(u.banned_until)).map((u) => u.id))
  return data.filter((p) => !removed.has(p.id)).map((p) => ({ id: p.id, name: p.full_name, role: p.role as ViewAs['role'] }))
}

/** Office and supervisors: the people whose access was removed in Settings, so pickers leave them out. Names only. */
export async function removedPeopleIds(): Promise<string[]> {
  const session = await getSessionRole()
  if (session?.role !== 'office' && session?.role !== 'supervisor') return []
  // shortcut: one page of 1000 logins (as Settings does)
  const { data: auth, error } = await createAdminClient().auth.admin.listUsers({ perPage: 1000 })
  if (error) throw new Error(error.message)
  return auth.users.filter((u) => accessRemoved(u.banned_until)).map((u) => u.id)
}
