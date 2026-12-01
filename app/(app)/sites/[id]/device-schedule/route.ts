import { ForbiddenError, requirePrices } from '@/lib/auth'
import { buildDeviceScheduleWorkbook, deviceScheduleSections } from '@/lib/device-schedule'
import { renderDeviceSchedulePdf } from '@/lib/device-schedule-pdf'
import type { Device } from '@/lib/devices'
import { jobLabel } from '@/lib/job-common'
import { fetchAll } from '@/lib/paging'

export const runtime = 'nodejs'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const notFound = () => new Response('Not found', { status: 404 })

// GET /sites/<id>/device-schedule?format=xlsx|pdf&job=<jobId>. Office and supervisors; no money in it. Read with the
// caller's own session, so row-level security gives a supervisor only the devices at sites where they have an active job.
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  let supabase
  try {
    ;({ supabase } = await requirePrices())
  } catch (e) {
    if (e instanceof ForbiddenError) return new Response('Forbidden', { status: 403 })
    throw e
  }
  const { id } = await params
  const query = new URL(request.url).searchParams
  const pdf = query.get('format') === 'pdf'
  const jobId = query.get('job')
  if (!UUID.test(id) || (jobId !== null && !UUID.test(jobId))) return notFound()

  const site = await supabase.from('properties').select('name, street1, street2, city, province, postal_code').eq('id', id).maybeSingle()
  if (site.error) throw site.error
  if (!site.data) return notFound()
  const all = await fetchAll((from, to) => supabase.from('devices').select('*').eq('property_id', id).order('created_at').order('id').range(from, to)) as Device[]
  const devices = jobId ? all.filter((d) => d.job_id === jobId) : all

  const ids = (pick: (d: Device) => string | null) => [...new Set(devices.map(pick).filter((x): x is string => !!x))]
  const [people, jobs, items, company] = await Promise.all([
    supabase.from('profiles').select('id, full_name').in('id', ids((d) => d.installed_by)),
    supabase.from('jobs').select('id, job_number, phase_no').in('id', [...new Set([...ids((d) => d.job_id), ...(jobId ? [jobId] : [])])]),
    supabase.from('items').select('id, warranty_months').in('id', ids((d) => d.item_id)),
    supabase.from('company_settings').select('company_name, address, phone, email').maybeSingle(),   // office only: a supervisor gets the logo alone
  ])
  for (const r of [people, jobs, items, company]) if (r.error) throw r.error
  const jobLabels = new Map((jobs.data ?? []).map((j) => [j.id, jobLabel(j.job_number, j.phase_no)]))
  const sections = deviceScheduleSections(devices, {
    labelById: new Map(all.map((d) => [d.id, d.label])),   // a switch can be on another job's list
    installerName: new Map((people.data ?? []).map((p) => [p.id, p.full_name])),
    jobLabel: jobLabels,
    warrantyMonths: new Map((items.data ?? []).map((i) => [i.id, i.warranty_months])),
  })
  const s = site.data
  const siteName = s.name || [s.street1, s.street2, s.city, s.province, s.postal_code].filter(Boolean).join(', ') || 'Site'
  const job = jobId ? jobLabels.get(jobId) : undefined
  const c = company.data
  const file = pdf
    ? await renderDeviceSchedulePdf(sections, {
      siteName, jobLabel: job, date: new Date().toLocaleDateString('en-US', { timeZone: 'America/Phoenix' }),
      company: { name: c?.company_name ?? '', address: c?.address ?? '', phone: c?.phone ?? '', email: c?.email ?? '' },
    })
    : await buildDeviceScheduleWorkbook(sections, { siteName, jobLabel: job })
  const name = `Device schedule ${[siteName, job].filter(Boolean).join(' ')}`.replace(/[^\w .-]/g, '')
  return new Response(new Uint8Array(file), {
    headers: {
      'Content-Type': pdf ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="${name}.${pdf ? 'pdf' : 'xlsx'}"`,
      'Cache-Control': 'no-store',
    },
  })
}
