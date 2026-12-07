import { ForbiddenError, requirePerm } from '@/lib/auth'
import { jobLabel } from '@/lib/job-common'
import { poLineMoney, sumMoney } from '@/lib/po-cost'
import { renderPoPdf, type PoPdfData } from '@/lib/po-pdf'
import type { PoStatus } from '@/lib/purchasing'

export const runtime = 'nodejs'

const notFound = () => new Response('Not found', { status: 404 })

const phoenixDateFmt = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Phoenix',
  month: 'short',
  day: 'numeric',
  year: 'numeric',
})

export async function GET(_request: Request, { params }: { params: Promise<{ poId: string }> }) {
  let supabase
  try {
    ;({ supabase } = await requirePerm('purchasing.po'))   // the PO with its costs: Send POs (which requires See costs)
  } catch (e) {
    if (e instanceof ForbiddenError) return new Response('Forbidden', { status: 403 })
    throw e
  }

  const { poId } = await params
  const poRes = await supabase
    .from('job_purchase_orders')
    .select('*, job:jobs(id, job_number, phase_no, title, customer_name, site_address), supplier:suppliers(name, email)')
    .eq('id', poId)
    .single()

  if (poRes.error) {
    if (poRes.error.code === '22P02' || poRes.error.code === 'PGRST116') return notFound()
    throw poRes.error
  }

  const po = poRes.data
  if (!po.po_number.trim()) return new Response('Add a PO number first', { status: 409 })

  const [itemsRes, companyRes] = await Promise.all([
    supabase.from('job_purchase_order_items').select('*').eq('po_id', poId).order('sort_order').order('id'),
    supabase.from('company_settings').select('company_name, address, phone, email').single(),
  ])
  if (itemsRes.error) throw itemsRes.error
  if (companyRes.error) throw companyRes.error

  const ids = itemsRes.data.map((i) => i.id)
  const costMap = new Map<string, number>()
  if (ids.length > 0) {
    for (let i = 0; i < ids.length; i += 100) {
      const cRes = await supabase
        .from('job_purchase_order_item_costs')
        .select('po_item_id, unit_cost_cents')
        .in('po_item_id', ids.slice(i, i + 100))
      if (cRes.error) throw cRes.error
      for (const row of cRes.data) costMap.set(row.po_item_id, Number(row.unit_cost_cents))
    }
  }

  const job = po.job as unknown as {
    id: string
    job_number: number
    phase_no: number | null
    title: string
    customer_name: string
    site_address: string
  } | null
  const supplier = po.supplier as unknown as { name: string; email: string } | null
  const status = po.status as PoStatus

  const lineRollups = itemsRes.data.map((item) => {
    const unitCostCents = costMap.get(item.id) ?? 0
    const m = poLineMoney(status, item, unitCostCents)
    return { item, unitCostCents, m }
  })
  const totalCents = sumMoney(lineRollups.map((r) => r.m)).orderedCents

  const pdfData: PoPdfData = {
    company: {
      name: companyRes.data.company_name,
      address: companyRes.data.address,
      phone: companyRes.data.phone,
      email: companyRes.data.email,
    },
    poNumber: po.po_number.trim(),
    date: phoenixDateFmt.format(new Date()),
    vendor: {
      name: supplier?.name || po.vendor_name || 'Unassigned Vendor',
      email: supplier?.email ?? '',
    },
    job: {
      label: job ? jobLabel(job.job_number, job.phase_no) : '',
      title: job?.title ?? '',
      customerName: job?.customer_name ?? '',
    },
    shipTo: po.fulfillment_method === 'site_delivery' ? (job?.site_address || 'Site delivery') : 'Will call',
    // "2026-12-05" → "Dec 5, 2026", read as a calendar date (no time zone shift)
    expectedDate: po.expected_date
      ? new Date(`${po.expected_date}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
      : null,
    notes: po.notes,
    lines: lineRollups.map(({ item, unitCostCents, m }) => ({
      manufacturer: item.manufacturer,
      partNumber: item.part_number,
      description: item.description,
      quantity: Number(item.quantity_ordered),
      unit: item.unit,
      // a line with no cost entered prints blank, so a vendor never reads it as a free item
      unitCostCents: costMap.has(item.id) ? unitCostCents : null,
      extCents: costMap.has(item.id) ? m.orderedCents : null,
    })),
    totalCents,
  }

  const buf = await renderPoPdf(pdfData)
  const safeName = po.po_number.trim().replace(/[^\w .-]/g, '') || 'PO'
  return new Response(new Uint8Array(buf), {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Cache-Control': 'no-store',
      'Content-Disposition': `attachment; filename="PO ${safeName}.pdf"`,
    },
  })
}
