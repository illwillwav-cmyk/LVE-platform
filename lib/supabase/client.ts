import { createBrowserClient } from '@supabase/ssr'
import type { Database } from '@/lib/database.types'
import { readOnlyClient } from '@/lib/supabase/read-only'

// Set by the View as context (components/view-as/context.tsx) while an office user views as someone: every client
// handed out is then read only. Entering and leaving View as reload the page, so this never outlives it.
let readOnlyAs: string | null = null
export function setReadOnlyAs(name: string | null) {
  if (typeof window !== 'undefined') readOnlyAs = name   // never on the server, where the module is shared by requests
}

export function createClient() {
  const client = createBrowserClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!
  )
  return readOnlyAs ? readOnlyClient(client, readOnlyAs) : client
}
