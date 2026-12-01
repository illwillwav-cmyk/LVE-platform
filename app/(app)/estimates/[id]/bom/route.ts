import { ForbiddenError, requirePrices } from '@/lib/auth'
import { bomDataFromRead, buildBom, type BomPart, type BomRead } from '@/lib/bom'
import { fetchEstimateData, type EstimateData } from '@/lib/estimate-data'
import { buildBomWorkbook, type WorkbookMeta } from '@/lib/estimate-xlsx'
import { jobLabel } from '@/lib/job-common'
import { fetchAll } from '@/lib/paging'

const notFound = () => new Response('Not found', { status: 404 })

// The BOM holds cost: office and supervisors, read with the caller's own session so row-level security applies.
// It is always the accepted (current) version with the alternates the acceptance recorded; there is no ?version.
// A supervisor reads only job_bom (material fields of an active job's accepted version), never the estimate (Q17).
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  let supabase, role
  try {
    ;({ supabase, role } = await requirePrices())
  } catch (e) {
    if (e instanceof ForbiddenError) return new Response('Forbidden', { status: 403 })
    throw e
  }
  const { id } = await params
  let data: EstimateData
  let companyName: string | null = null
  if (role === 'supervisor') {
    const read = await supabase.rpc('job_bom', { p_estimate_id: id })
    // A malformed id, or no active job on this estimate the supervisor can see.
    if (read.error?.code === '22P02' || (!read.error && read.data === null)) return notFound()
    if (read.error) throw read.error
    const r = read.data as unknown as BomRead
    data = bomDataFromRead(r)
    companyName = r.company_name
  } else {
    try {
      data = await fetchEstimateData(supabase, id)
    } catch (e) {
      // No such row, a row hidden by RLS, or a malformed id.
      const code = (e as { code?: string }).code
      if (code === 'PGRST116' || code === '22P02') return notFound()
      throw e
    }
    if (data.estimate.status !== 'accepted') return new Response('Available once the estimate is accepted', { status: 409 })
  }

  const [items, company, job] = await Promise.all([
    // shortcut: reads the whole catalogue (a list of ids would not fit in one URL); filter in SQL when it reaches tens of thousands of items.
    // supplier join is office-only via RLS; for supervisors it safely returns null.
    fetchAll((from, to) => supabase.from('items').select('id, manufacturer, part_number, name, unit, package_feet, supplier:suppliers!items_supplier_id_fkey(name)').order('id').range(from, to)),
    companyName === null ? supabase.from('company_settings').select('company_name, address, phone, email').single() : null,
    supabase.from('jobs').select('job_number, phase_no').eq('estimate_id', id).maybeSingle(),
  ])
  if (company?.error) throw company.error
  const parts: Record<string, BomPart> = Object.fromEntries(items.map((i) => {
    const sup = i.supplier as { name: string } | null
    return [i.id, { manufacturer: i.manufacturer, part_number: i.part_number, name: i.name, unit: i.unit, package_feet: i.package_feet, vendor: sup?.name ?? '' }]
  }))
  const meta: WorkbookMeta = {
    companyName: companyName ?? company!.data!.company_name,
    companyAddress: company?.data?.address ?? '',
    companyPhone: company?.data?.phone ?? '',
    companyEmail: company?.data?.email ?? '',
    jobNumber: job.data ? jobLabel(job.data.job_number, job.data.phase_no) : null,
  }
  const file = await buildBomWorkbook(data, buildBom(data, parts), meta)
  return new Response(new Uint8Array(file), {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="E-${data.estimate.estimate_number}-v${data.version.version_no}-BOM.xlsx"`,
      'Cache-Control': 'no-store',
    },
  })
}
