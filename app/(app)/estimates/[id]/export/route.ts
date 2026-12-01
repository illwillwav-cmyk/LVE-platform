import { ForbiddenError, requireOffice } from '@/lib/auth'
import { fetchEstimateData, toPricingInput } from '@/lib/estimate-data'
import { buildEstimateWorkbook, type WorkbookMeta } from '@/lib/estimate-xlsx'
import { jobLabel } from '@/lib/job-common'
import { priceEstimate } from '@/lib/pricing'

// Office only: the workbook holds labour, sell and margin (Q17). Read with the caller's own session so row-level security applies.
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  let supabase
  try {
    ;({ supabase } = await requireOffice())
  } catch (e) {
    if (e instanceof ForbiddenError) return new Response('Forbidden', { status: 403 })
    throw e
  }
  const { id } = await params
  let data
  try {
    data = await fetchEstimateData(supabase, id, new URL(request.url).searchParams.get('version') ?? undefined)
  } catch (e) {
    // No such row, a row hidden by RLS, or a malformed id.
    const code = (e as { code?: string }).code
    if (code === 'PGRST116' || code === '22P02') return new Response('Not found', { status: 404 })
    throw e
  }
  const [company, job] = await Promise.all([
    supabase.from('company_settings').select('company_name, address, phone, email').single(),
    supabase.from('jobs').select('job_number, phase_no').eq('estimate_id', id).maybeSingle(),
  ])
  const meta: WorkbookMeta = {
    companyName: company.data?.company_name ?? 'Your Company',
    companyAddress: company.data?.address ?? '',
    companyPhone: company.data?.phone ?? '',
    companyEmail: company.data?.email ?? '',
    jobNumber: job.data ? jobLabel(job.data.job_number, job.data.phase_no) : null,
  }
  const { sections, settings } = toPricingInput(data)
  const file = await buildEstimateWorkbook(data, priceEstimate(sections, settings), meta)
  const name = `${data.estimate.is_template ? 'template' : `E-${data.estimate.estimate_number}`}-v${data.version.version_no}.xlsx`
  return new Response(new Uint8Array(file), {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="${name}"`,
      'Cache-Control': 'no-store',
    },
  })
}
