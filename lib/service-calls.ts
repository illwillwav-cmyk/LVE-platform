// Service and warranty calls: office and supervisor screens. Never imported by a tech screen (lib/tech.test.ts):
// a tech sees no billing word and no warranty word. No money here: billing words, dates and job numbers only.
import type { SupabaseClient } from '@supabase/supabase-js'
import { warrantyEnds as closeoutWarrantyEnds } from './closeout'
import type { Database } from './database.types'
import { warrantyEnds as deviceWarrantyEnds } from './devices'
import { fetchAll } from './paging'

type Db = SupabaseClient<Database>
export type ServiceBilling = 'to_invoice' | 'covered' | 'warranty' | 'no_charge' | 'invoiced'

export const BILLING_LABELS: Record<ServiceBilling, string> = {
  to_invoice: 'To invoice', covered: 'Covered', warranty: 'Warranty', no_charge: 'No charge', invoiced: 'Invoiced',
}
// What the office may pick on the job page (Covered comes with agreements, a later part).
export const BILLING_CHOICES: ServiceBilling[] = ['to_invoice', 'warranty', 'no_charge', 'invoiced']

// public.service_call_site
export interface SiteDevice {
  id: string; label: string; location: string; device_type: string | null
  warranty_ends: string | null; installed_on: string; item_warranty_months: number | null; install_job_id: string | null
}
export interface SiteInstallJob {
  id: string; job_number: number; phase_no: number | null; status: 'active' | 'complete'
  completed_at: string | null; warranty_start: string | null; warranty_months: number
}
export interface CallSite { devices: SiteDevice[]; install_jobs: SiteInstallJob[] }   // install jobs: last completed first

export const callSiteKey = (propertyId: string) => ['service-call-site', propertyId] as const
export async function fetchCallSite(db: Db, propertyId: string): Promise<CallSite> {
  const { data, error } = await db.rpc('service_call_site', { p_property_id: propertyId })
  if (error) throw error
  return data as unknown as CallSite
}

// Is the call under warranty? Yes when the device's warranty end (its own date, else install day + the item's months)
// or the install job's warranty end (its warranty start + months) is today or later. The install job is the device's
// installing job, else the site's last completed install job; it is the job the call is a warranty call for.
export function serviceWarranty(device: SiteDevice | null, jobs: SiteInstallJob[], today: string):
  { warranty: boolean; ends: string | null; jobId: string | null } {
  const job = (device?.install_job_id && jobs.find((j) => j.id === device.install_job_id)) || jobs.find((j) => j.status === 'complete') || null
  const ends = [
    device ? deviceWarrantyEnds(device, device.item_warranty_months) : null,
    job?.warranty_start ? closeoutWarrantyEnds(job.warranty_start, job.warranty_months) : null,
  ].filter((d): d is string => !!d).sort().at(-1) ?? null
  return { warranty: ends !== null && ends >= today, ends, jobId: job?.id ?? null }
}

export interface NewCall {
  customerId: string; propertyId: string; title: string; details: string
  deviceId: string | null; warranty: boolean; warrantyOfJobId: string | null
}

// The database's refusals in words the caller can act on.
const REFUSALS: Record<string, string> = {
  'say what the call is about': 'Say what the call is about.',
  'that site is not this customer\'s': 'That site is not this customer’s. Pick the site again.',
  'that device is not at this site': 'That device is not at this site. Pick the device again.',
  'that install job is not at this site': 'That install job is not at this site. Untick Warranty or pick the site again.',
  'Another call took that number just now. Try again.': 'Another call took that number just now. Try again.',
}
export const callRefusal = (message: string) => REFUSALS[message] ?? 'Couldn’t take the call. Try again.'

export async function createServiceCall(db: Db, c: NewCall): Promise<string> {
  const { data, error } = await db.rpc('create_service_call', {
    p_customer_id: c.customerId, p_property_id: c.propertyId, p_title: c.title.trim(), p_details: c.details,
    ...(c.deviceId ? { p_device_id: c.deviceId } : {}), p_warranty: c.warranty,
    ...(c.warranty && c.warrantyOfJobId ? { p_warranty_of_job_id: c.warrantyOfJobId } : {}),
  })
  if (error) throw new Error(callRefusal(error.message), { cause: error })
  return data
}

export async function setServiceBilling(db: Db, jobId: string, billing: ServiceBilling): Promise<void> {
  const { data, error } = await db.from('jobs').update({ service_billing: billing }).eq('id', jobId).select('id')
  if (error) throw error
  if (!data.length) throw new Error('This call no longer exists')
}

// A call's live (not cancelled) visits: the earliest not yet over, and the start of the latest visited one. Visited
// is Completed (even early) or checked in (In progress) and over; a past visit still Scheduled was missed and is neither.
export interface CallVisit { status: string; starts_at: string; ends_at: string }
export function serviceVisits(visits: CallVisit[], now: Date): { nextVisit: string | null; lastVisit: string | null } {
  const ended = (v: CallVisit) => new Date(v.ends_at).getTime() <= now.getTime()
  const visited = (v: CallVisit) => v.status === 'completed' || (v.status === 'in_progress' && ended(v))
  const upcoming = (v: CallVisit) => (v.status === 'scheduled' || v.status === 'in_progress') && !ended(v)
  return {
    nextVisit: visits.filter(upcoming).map((v) => v.starts_at).sort()[0] ?? null,
    lastVisit: visits.filter(visited).map((v) => v.starts_at).sort().at(-1) ?? null,
  }
}
const visitedFmt = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Phoenix', month: 'short', day: 'numeric' })
export const visitedLabel = (iso: string) => `Visited ${visitedFmt.format(new Date(iso))}`
// Techs often don't check in through LVE yet, so a past visit still 'scheduled' may have happened: the office decides.
export const missedVisit = (visits: CallVisit[], now: Date): string | null =>
  visits.filter((v) => v.status === 'scheduled' && new Date(v.ends_at).getTime() <= now.getTime()).map((v) => v.starts_at).sort().at(-1) ?? null
export const missedLabel = (iso: string) => `Visit ${visitedFmt.format(new Date(iso))}, no check-in`

// The /service Calls tab: open calls, oldest first, each with its next live visit, else its last one.
export interface ServiceCallRow {
  id: string; job_number: number; title: string; customer_name: string; site_address: string
  service_billing: string | null; created_at: string; nextVisit: string | null; lastVisit: string | null
}
export const serviceCallsKey = ['service', 'calls'] as const
export async function fetchServiceCalls(db: Db): Promise<ServiceCallRow[]> {
  const rows = await fetchAll((from, to) => db.from('jobs')
    .select('id, job_number, title, customer_name, site_address, service_billing, created_at, job_schedules(starts_at, ends_at, status)')
    .eq('kind', 'service').eq('status', 'active').order('created_at').order('id').range(from, to))
  const now = new Date()
  return rows.map(({ job_schedules, ...r }) => ({ ...r, ...serviceVisits(job_schedules, now) }))
}
