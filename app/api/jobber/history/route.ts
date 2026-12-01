import { NextResponse } from 'next/server'
import { ForbiddenError, requireOffice } from '@/lib/auth'
import { getJobberClient } from '@/lib/jobber'
import { JobberReauthRequired } from '@/lib/jobber/tokens'

// A customer's or site's Jobber requests, quotes, jobs, visits and invoices, read live. Office only (totals).
export async function GET(request: Request) {
  let supabase
  try {
    ;({ supabase } = await requireOffice())
  } catch (e) {
    if (e instanceof ForbiddenError) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    throw e
  }
  const url = new URL(request.url)
  const siteId = url.searchParams.get('site')
  const customerId = url.searchParams.get('customer')
  let clientJobberId: string, siteJobberId: string | null = null
  if (siteId) {
    const { data, error } = await supabase.from('properties').select('jobber_id, customer:customers(jobber_id)').eq('id', siteId).maybeSingle()
    if (error || !data?.customer) return NextResponse.json({ error: 'Site not found' }, { status: 404 })
    clientJobberId = data.customer.jobber_id
    siteJobberId = data.jobber_id
  } else if (customerId) {
    const { data, error } = await supabase.from('customers').select('jobber_id').eq('id', customerId).maybeSingle()
    if (error || !data) return NextResponse.json({ error: 'Customer not found' }, { status: 404 })
    clientJobberId = data.jobber_id
  } else return NextResponse.json({ error: 'customer or site is required' }, { status: 400 })

  // Added in LVE, not in Jobber yet: nothing to read.
  if (clientJobberId.startsWith('local:')) return NextResponse.json({ items: [] })
  try {
    const items = await getJobberClient().listHistory(clientJobberId)
    return NextResponse.json({ items: siteJobberId ? items.filter((i) => i.propertyId === siteJobberId) : items })
  } catch (e) {
    const message = e instanceof Error ? e.message : 'unknown error'   // lib/jobber messages never contain tokens
    return NextResponse.json({ error: `Could not read Jobber: ${message}` }, { status: e instanceof JobberReauthRequired ? 409 : 502 })
  }
}
