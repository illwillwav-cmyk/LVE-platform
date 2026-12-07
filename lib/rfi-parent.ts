import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from './database.types'
import { jobLabel } from './job-common'

export type RfiParent = {
  customerId: string; customer: { name: string; company_name: string }; title: string; jobNo: string
  /** The Site field: `<site name>, <street>, <city>, <state>`, else the job's site address */
  site: string
  /** `<customer company name or name> · <site name, else city, state>` */
  customerLine: string
}

const COLS = 'customer_id, title, customer:customers(name, company_name), property:properties(name, street1, city, province)'

// The customer, site and job number an RFI's header is filled from. Null when the parent is missing or has no customer.
export async function fetchRfiParent(db: SupabaseClient<Database>, p: { estimate_id: string | null; job_id: string | null }): Promise<RfiParent | null> {
  const q = p.estimate_id
    ? await db.from('estimates').select(`${COLS}, estimate_number`).eq('id', p.estimate_id).maybeSingle()
    : await db.from('jobs').select(`${COLS}, job_number, phase_no, site_address`).eq('id', p.job_id!).maybeSingle()
  if (q.error) throw q.error
  const r = q.data as unknown as {
    customer_id: string | null; title: string; customer: { name: string; company_name: string } | null
    property: { name: string; street1: string; city: string; province: string } | null
    estimate_number?: number | null; job_number?: number; phase_no?: number | null; site_address?: string
  } | null
  if (!r?.customer_id || !r.customer) return null
  const pr = r.property
  // a site named only by its street is better described by its city
  const named = !!pr && !!pr.name.trim() && pr.name.trim().toLowerCase() !== pr.street1.trim().toLowerCase()
  const short = named ? pr.name.trim() : pr ? [pr.city, pr.province].filter(Boolean).join(', ') : ''
  const site = pr
    ? [named ? pr.name : '', pr.street1, pr.city, pr.province].map((x) => x.trim()).filter(Boolean).join(', ')
    : (r.site_address ?? '').trim()
  const who = r.customer.company_name || r.customer.name
  return {
    customerId: r.customer_id, customer: r.customer, title: r.title, site,
    jobNo: p.estimate_id ? `E-${r.estimate_number ?? ''}` : jobLabel(r.job_number!, r.phase_no),
    customerLine: short ? `${who} · ${short}` : who,
  }
}
