import { accessRemoved, requireOffice } from '@/lib/auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { VaultTab } from '../vault-tab'

export default async function SecuritySettings() {
  const { supabase } = await requireOffice()
  const { data: profiles, error } = await supabase.from('profiles').select('id, full_name').order('full_name')
  if (error) throw new Error(error.message)
  // shortcut: one page of 1000 logins, enough for this company; page through listUsers if it ever grows past that
  const { data: auth, error: authError } = await createAdminClient().auth.admin.listUsers({ perPage: 1000 })
  if (authError) throw new Error(authError.message)
  const removed = new Set(auth.users.filter((u) => accessRemoved(u.banned_until)).map((u) => u.id))
  return <VaultTab people={profiles.map((p) => ({ ...p, removed: removed.has(p.id) }))} />
}
