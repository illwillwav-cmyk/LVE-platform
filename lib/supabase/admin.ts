import { createClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/database.types'

// Server only: the secret key bypasses RLS. This is the only file that reads it.
export function createAdminClient() {
  return createClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
}
