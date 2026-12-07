import type { SupabaseClient } from '@supabase/supabase-js'

export const readOnlyMessage = (name: string) => `Read only while viewing as ${name}.`
// The name being viewed as, on a read-only client: lib/upload.ts's resumable path sends no request through `storage`.
export const READ_ONLY_AS = Symbol('read only as')

const TABLE_WRITES = new Set(['insert', 'update', 'upsert', 'delete'])
const FILE_WRITES = new Set(['upload', 'update', 'remove', 'move', 'copy', 'createSignedUploadUrl', 'uploadToSignedUrl'])
// The RPCs field and tech screens call only to read. Any other RPC (a new one too) is refused while viewing as.
const READ_RPCS = new Set([
  'job_budget', 'site_other_jobs', 'job_flow_counts', 'unread_notification_count', 'site_summaries', 'search_sites', 'search_site',
  'search_guides', 'quick_search', 'list_crew_catalog_items', 'job_package_feet', 'job_material_actuals', 'job_last_checkout',
  'job_hours_used', 'house_standards', 'service_call_site', 'vault_events', 'job_rfi_pins', 'job_device_marks',
  'my_permissions', 'effective_permissions',
])

// Methods named in `blocked` throw; everything else is the real object's, bound to it.
function guard<T extends object>(target: T, blocked: Set<string>, refuse: () => never): T {
  return new Proxy(target, {
    get(t, p) {
      if (typeof p === 'string' && blocked.has(p)) return refuse
      const v = Reflect.get(t, p, t)
      return typeof v === 'function' ? v.bind(t) : v
    },
  })
}

// The browser client while an office user views as someone: every write throws before a request leaves the browser.
// The office user's own login is the one in use, so this is what keeps View as read only (RLS would allow the office).
export function readOnlyClient<T extends SupabaseClient<any>>(client: T, name: string): T { // eslint-disable-line @typescript-eslint/no-explicit-any
  const refuse = (): never => { throw new Error(readOnlyMessage(name)) }
  return new Proxy(client, {
    get(t, p) {
      if (p === READ_ONLY_AS) return name
      if (p === 'from') return (table: string) => guard(t.from(table), TABLE_WRITES, refuse)
      if (p === 'rpc') return (fn: string, ...rest: unknown[]) => (READ_RPCS.has(fn) ? (t.rpc as (...a: unknown[]) => unknown)(fn, ...rest) : refuse())
      if (p === 'storage') return { from: (bucket: string) => guard(t.storage.from(bucket), FILE_WRITES, refuse) }
      if (p === 'schema') return refuse   // another schema's tables would slip past `from`
      if (p === 'rest' || p === 'functions' || p === 'channel') refuse()   // raw PostgREST, edge functions, realtime sends
      const v = Reflect.get(t, p, t)
      return typeof v === 'function' ? v.bind(t) : v
    },
  })
}
