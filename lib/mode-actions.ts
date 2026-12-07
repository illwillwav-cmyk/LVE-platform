'use server'

import { cookies } from 'next/headers'
import { getSessionRole } from '@/lib/auth'
import { MODE_COOKIE, type Mode } from '@/lib/mode'

export async function setMode(mode: Mode): Promise<{ ok: true } | { ok: false; message: string }> {
  if (mode !== 'field' && mode !== 'office') return { ok: false, message: 'Unknown mode.' }
  const session = await getSessionRole()
  if (session?.role !== 'office') return { ok: false, message: 'Only office users can switch modes.' }
  ;(await cookies()).set(MODE_COOKIE, mode, { path: '/', sameSite: 'lax', maxAge: 60 * 60 * 24 * 365 })
  return { ok: true }
}
