'use server'

import { createAdminClient } from '@/lib/supabase/admin'
import { createClient } from '@/lib/supabase/server'

// The one action someone on a starting password may run (lib/auth refuses them everywhere else). Supabase refuses
// the same password, so the starting one cannot be kept. The caller refreshes its session afterwards so the token
// the proxy reads no longer carries the flag.
export async function choosePassword(password: string): Promise<{ ok: true } | { ok: false; message: string }> {
  const supabase = await createClient()
  const { data } = await supabase.auth.getUser()
  if (!data?.user) return { ok: false, message: 'You are signed out. Sign in again.' }
  const { error } = await supabase.auth.updateUser({ password })
  if (error?.code === 'same_password') return { ok: false, message: 'Choose a password different from your starting one.' }
  if (error) return { ok: false, message: error.message }
  if (data.user.app_metadata?.must_change_password) {
    const { error: flagError } = await createAdminClient().auth.admin.updateUserById(data.user.id, {
      app_metadata: { must_change_password: false },
    })
    // Retrying the same new password would be refused as same_password, so ask for another one.
    if (flagError) return { ok: false, message: 'Your password was saved, but the app could not finish. Choose another new password to try again.' }
  }
  return { ok: true }
}
