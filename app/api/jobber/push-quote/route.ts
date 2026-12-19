import { NextResponse } from 'next/server'
import { ForbiddenError, requireOffice } from '@/lib/auth'
import { phoenixToday } from '@/lib/az-clock'
import { fetchEstimateData, toPricingInput } from '@/lib/estimate-data'
import { getJobberClient } from '@/lib/jobber'
import { buildJobberQuotePayload, jobberShow, pushMessage, pushQuote } from '@/lib/jobber/quote'
import { isLocal } from '@/lib/customers'
import { jobLabel } from '@/lib/job-common'
import { JobberReauthRequired } from '@/lib/jobber/tokens'
import { priceEstimate } from '@/lib/pricing'
import { buildProposalSnapshot, fetchProposalParts, type PriceDisplay } from '@/lib/proposal'
import { viewingAsRefusal } from '@/lib/view-as'

export async function POST(request: Request) {
  let supabase
  try {
    ;({ supabase } = await requireOffice())
  } catch (e) {
    if (e instanceof ForbiddenError) return new NextResponse('Forbidden', { status: 403 })
    throw e
  }
  // View as is read only: no pushing to or pulling from Jobber while viewing as someone.
  const viewing = await viewingAsRefusal()
  if (viewing) return NextResponse.json({ error: viewing.message }, { status: 409 })

  const body = (await request.json().catch(() => null)) as { estimateId?: string; versionId?: string } | null
  const estimateId = body?.estimateId
  if (!estimateId) {
    return NextResponse.json({ error: 'estimateId is required' }, { status: 400 })
  }

  let data
  try {
    data = await fetchEstimateData(supabase, estimateId, body?.versionId)
  } catch (e) {
    const code = (e as { code?: string }).code
    if (code === 'PGRST116' || code === '22P02') {
      return NextResponse.json({ error: 'Estimate not found' }, { status: 404 })
    }
    throw e
  }

  if (data.estimate.is_template) {
    return NextResponse.json({ error: 'Templates cannot be pushed to Jobber' }, { status: 400 })
  }
  if (!data.estimate.customer_id) {
    return NextResponse.json({ error: 'Assign a customer to this estimate before pushing to Jobber' }, { status: 400 })
  }

  const [customerRes, propertyRes, companyRes, proposalRes, parts] = await Promise.all([
    supabase.from('customers').select('id, name, jobber_id').eq('id', data.estimate.customer_id).single(),
    data.estimate.property_id
      ? supabase.from('properties').select('id, jobber_id').eq('id', data.estimate.property_id).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    supabase.from('company_settings').select('company_name, address, phone, email, default_inclusions, default_exclusions, default_terms').single(),
    supabase.from('proposals').select('*').eq('version_id', data.version.id).maybeSingle(),
    fetchProposalParts(supabase, data.version.id),
  ])

  if (customerRes.error || !customerRes.data) {
    return NextResponse.json({ error: 'Customer not found' }, { status: 404 })
  }
  // A customer added in LVE has a placeholder 'local:<uuid>' id that Jobber can't read.
  if (!customerRes.data.jobber_id || isLocal(customerRes.data)) {
    return NextResponse.json(
      { error: `Customer "${customerRes.data.name}" isn't in Jobber yet (it was added in LVE or not synced). Add it in Jobber, go to Settings → Jobber → Sync customers now, then pick the synced customer.` },
      { status: 400 },
    )
  }

  const { sections, settings } = toPricingInput(data)
  const totals = priceEstimate(sections, settings)
  const co = {
    name: companyRes.data?.company_name ?? 'Your Company',
    address: companyRes.data?.address ?? '',
    phone: companyRes.data?.phone ?? '',
    email: companyRes.data?.email ?? '',
  }
  const prop = proposalRes.data
  const wording = {
    priceDisplay: 'itemised' as PriceDisplay,
    options: jobberShow(prop?.options), // always one line per part + a Labor line, like Jobber quote #907
    scope: prop?.scope ?? '',
    inclusions: prop?.inclusions ?? companyRes.data?.default_inclusions ?? '',
    exclusions: prop?.exclusions ?? companyRes.data?.default_exclusions ?? '',
    terms: prop?.terms ?? companyRes.data?.default_terms ?? '',
  }
  const today = phoenixToday()   // not the server's UTC date: after 5 pm Arizona that is already tomorrow
  const snapshot = buildProposalSnapshot(data, totals, wording, co, today, parts)

  // A change order's quote names its job: "CO-2 for J-1003: …".
  let changeOrder: { no: number; jobLabel: string } | undefined
  if (data.estimate.change_order_job_id) {
    const { data: job, error } = await supabase.from('jobs').select('job_number, phase_no').eq('id', data.estimate.change_order_job_id).single()
    if (error) return NextResponse.json({ error: 'Could not read the change order’s job' }, { status: 500 })
    changeOrder = { no: data.estimate.change_order_no!, jobLabel: jobLabel(job.job_number, job.phase_no) }
  }

  // Only the live proposal's link: the current version, sent or viewed, and a site URL to build it from.
  const site = process.env.NEXT_PUBLIC_SITE_URL
  const live = data.version.id === data.estimate.current_version_id && ['sent', 'viewed'].includes(data.estimate.status)
  const payload = buildJobberQuotePayload(
    snapshot,
    customerRes.data.jobber_id,
    propertyRes.data && !isLocal(propertyRes.data) ? propertyRes.data.jobber_id : null, // a site added in LVE isn't in Jobber
    changeOrder,
    site && live && prop?.token && prop.sent_at ? `${site}/p/${prop.token}` : undefined,
  )

  try {
    // Dec 16: a second push rewrites the quote already in Jobber; a sent one gets a fresh draft instead.
    const est = data.estimate as { jobber_quote_id?: string | null; jobber_quote_number?: string | null }
    const pushed = await pushQuote(getJobberClient(), est.jobber_quote_id ?? null, est.jobber_quote_number ?? null, payload)
    const created = pushed.quote
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const untyped = supabase as any
    const { data: saved, error: saveError } = await untyped
      .from('estimates')
      .update({
        jobber_quote_id: created.id,
        jobber_quote_number: created.quoteNumber || null,
        jobber_quote_url: created.webUri || null,
        jobber_pushed_at: new Date().toISOString(),
      })
      .eq('id', estimateId)
      .select('id')
    // Without the saved id the next push would make a second quote in Jobber, so say so instead of "Pushed".
    // An update RLS filters out gives no error and no rows, so that is a failed save too.
    if (saveError || !saved?.length) {
      const why = saveError ? ` (${saveError.message})` : ''
      return NextResponse.json(
        { error: pushed.mode === 'updated'
          ? `Updated Jobber Quote #${created.quoteNumber}, but LVE couldn't save its link${why}.`
          : `Jobber Quote #${created.quoteNumber} was made, but LVE couldn't save its link${why}. Don't push again: open the quote in Jobber.` },
        { status: 500 },
      )
    }

    return NextResponse.json({ ...created, mode: pushed.mode, message: pushMessage(pushed) })
  } catch (e) {
    const message = e instanceof Error ? e.message : 'Could not push quote to Jobber'
    return NextResponse.json(
      { error: message },
      { status: e instanceof JobberReauthRequired ? 409 : 502 },
    )
  }
}
