// Office only: customer requests (leads) and what they become, a walk booked on the schedule and then an estimate.
// Tech code never imports this module.
import type { SupabaseClient } from '@supabase/supabase-js'
import { phoenixTime } from '@/lib/az-clock'
import type { Database } from '@/lib/database.types'
import type { PinTone } from '@/lib/plans'
import { addWalkAssignees } from '@/lib/job-walks'
import { fetchAll } from '@/lib/paging'

type Db = SupabaseClient<Database>
export type RequestRow = Database['public']['Tables']['customer_requests']['Row']
export type RequestStatus = 'new' | 'walk_scheduled' | 'estimating' | 'won' | 'lost'
export type RequestSource = 'call' | 'website' | 'referral' | 'jobber' | 'other'

export const REQUEST_STATUSES: { value: RequestStatus; label: string }[] = [
  { value: 'new', label: 'New' },
  { value: 'walk_scheduled', label: 'Walk scheduled' },
  { value: 'estimating', label: 'Estimating' },
  { value: 'won', label: 'Won' },
  { value: 'lost', label: 'Lost' },
]
export const REQUEST_SOURCES: { value: RequestSource; label: string }[] = [
  { value: 'call', label: 'Call' },
  { value: 'website', label: 'Website' },
  { value: 'referral', label: 'Referral' },
  { value: 'jobber', label: 'Jobber' },
  { value: 'other', label: 'Other' },
]
export const requestStatusLabel = (s: string) => REQUEST_STATUSES.find((x) => x.value === s)?.label ?? s
const REQUEST_TONE: Record<string, PinTone> = { new: 'scheduled', walk_scheduled: 'review', estimating: 'prog', won: 'done', lost: 'todo' }
// The Studio status tone for a request; anything unknown reads as to-do.
export const requestTone = (s: string): PinTone => REQUEST_TONE[s] ?? 'todo'

type Customer = { name: string; company_name: string; phone: string; email: string } | null
type Property = { street1: string; street2: string; city: string } | null
export type RequestListRow = RequestRow & {
  customer: Customer
  property: Property
  estimator: { full_name: string } | null
  walk: { id: string; visit_starts_at: string | null; converted_estimate_id: string | null } | null
  estimate: { id: string; estimate_number: number | null } | null
}

export const requestsKey = ['customer-requests'] as const

export async function fetchRequests(db: Db): Promise<RequestListRow[]> {
  return fetchAll((from, to) =>
    db.from('customer_requests')
      .select(`*, customer:customers(name, company_name, phone, email), property:properties(street1, street2, city),
        estimator:profiles!customer_requests_estimator_id_fkey(full_name),
        walk:job_walks(id, visit_starts_at, converted_estimate_id), estimate:estimates(id, estimate_number)`)
      .order('created_at', { ascending: false }).order('id').range(from, to),
  ) as Promise<RequestListRow[]>
}

export const placeAddress = (p: Property): string => (p ? [p.street1, p.street2, p.city].filter(Boolean).join(', ') : '')
export const whoCalled = (r: Pick<RequestListRow, 'customer' | 'contact_name'>): string =>
  r.customer?.company_name || r.customer?.name || r.contact_name || 'Unknown caller'
export const requestSite = (r: Pick<RequestListRow, 'property' | 'site_address'>): string => placeAddress(r.property) || r.site_address

// What the walk starts with: who, where, the notes as its scope notes, and the booking on the schedule (Arizona time).
// Who walks it goes on job_walk_assignees (startWalk).
export interface WalkBooking { day: string; start: string; end: string }
export function walkFromRequest(r: RequestListRow, booking: WalkBooking | null): Database['public']['Tables']['job_walks']['Insert'] {
  const at = (hhmm: string) => {
    const [h, m] = hhmm.split(':').map(Number)
    return phoenixTime(booking!.day, h || 0, m || 0).toISOString()
  }
  const contact = [r.contact_name, r.contact_phone || r.customer?.phone].filter(Boolean).join(' ')
  return {
    title: r.what_for.trim() || `${whoCalled(r)} walk`,
    customer_id: r.customer_id,
    property_id: r.property_id,
    customer_name: whoCalled(r),
    site_address: requestSite(r),
    site_contact: contact,
    scope_notes: r.notes,
    ...(booking ? { visit_starts_at: at(booking.start), visit_ends_at: at(booking.end) } : {}),
  }
}

export function bookingProblem(b: WalkBooking): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(b.day)) return 'Pick a day.'
  if (!/^\d{2}:\d{2}$/.test(b.start) || !/^\d{2}:\d{2}$/.test(b.end)) return 'Pick a start and end time.'
  if (b.end <= b.start) return 'The end must be after the start.'
  return null
}

// The request is linked before the people are added, so a failed add never leaves a walk the request doesn't know (a
// second Start walk would make another). `peopleAdded` false: the walk is made; add them on the walk.
export async function startWalk(
  db: Db, r: RequestListRow, booking: WalkBooking | null, assigneeIds: string[],
): Promise<{ walkId: string; peopleAdded: boolean }> {
  const { data: walk, error } = await db.from('job_walks').insert(walkFromRequest(r, booking)).select('id').single()
  if (error) throw error
  const up = await db.from('customer_requests').update({ walk_id: walk.id, status: 'walk_scheduled' }).eq('id', r.id)
  if (up.error) throw up.error
  const peopleAdded = await addWalkAssignees(db, walk.id, assigneeIds).then(() => true, () => false)
  return { walkId: walk.id, peopleAdded }
}

// A walk not yet converted becomes the estimate (its devices and photos come along); otherwise a blank estimate with
// the request's customer and site. Either way the request links the estimate and reads Estimating.
export async function startEstimate(db: Db, r: RequestListRow): Promise<string> {
  if (!r.customer_id) throw new Error('Pick the customer for this request first.')
  let estimateId: string
  if (r.walk && !r.walk.converted_estimate_id) {
    const conv = await db.rpc('convert_job_walk_to_estimate', { p_walk_id: r.walk.id })
    if (conv.error) throw conv.error
    estimateId = conv.data
  } else if (r.walk?.converted_estimate_id) {
    estimateId = r.walk.converted_estimate_id
  } else {
    const made = await db.rpc('create_estimate', {
      p_title: r.what_for.trim() || `${whoCalled(r)} estimate`, p_customer_id: r.customer_id,
      ...(r.property_id ? { p_property_id: r.property_id } : {}),
    })
    if (made.error) throw made.error
    estimateId = made.data
  }
  const up = await db.from('customer_requests').update({ estimate_id: estimateId, status: 'estimating' }).eq('id', r.id)
  if (up.error) throw up.error
  return estimateId
}
