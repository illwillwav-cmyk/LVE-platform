import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { deviceKeys } from '@/lib/devices'
import { DevicesTab } from './devices-tab'

vi.mock('@/lib/supabase/client', () => ({ createClient: () => ({}) }))

const job = { id: 'j1', status: 'active', property_id: 'p1', customer_id: 'c1', estimate_id: null, baseline_version_id: null, job_number: 1007, phase_no: null }
const base = { property_id: 'p1', status: 'active', job_id: 'j1', closet: '', cable_id: '', patch_panel: '', panel_port: '', switch_id: null, switch_port: '', item_id: null, location: '', created_at: '2026-12-01', slot_id: null, job_material_id: null }
const sw = { ...base, id: 'sw', label: 'SW1', device_type: 'poe_switch', closet: 'IDF1', item_id: 'i-sw' }
const cam = { ...base, id: 'c1', label: 'CAM-01', device_type: 'camera', closet: 'IDF1', switch_id: 'sw', switch_port: '3', item_id: 'i-cam', slot_id: 's1', cable_id: 'IDF1-A-001' }
const slot = (id: string, label: string) => ({ id, job_id: 'j1', device_type: 'camera', label, location: 'Lobby', sort_order: 1, job_material_id: null })
const render = (data: object | null, j: object = job) => {
  const client = new QueryClient()
  if (data) client.setQueryData([...deviceKeys.job('j1'), 'office-devices'], data)
  return renderToStaticMarkup(<QueryClientProvider client={client}><DevicesTab job={j as Parameters<typeof DevicesTab>[0]['job']} /></QueryClientProvider>)
}

describe('DevicesTab', () => {
  const data = { materials: [], slots: [slot('s1', 'CAM-01'), slot('s2', 'CAM-02')], devices: [sw, cam], cable: [{ id: 'm1', description: 'Cat6 CMP', cable_kind: 'cat_copper', quantity: 1200, unit: 'ft' }],
    poe: [{ id: 'i-sw', poe_watts: 370, poe_draw_w: null }, { id: 'i-cam', poe_watts: null, poe_draw_w: 12 }] }
  it('shows the system tile, the cabling, every slot with Recorded / Not recorded, the closet\'s PoE, and no money', () => {
    const html = render(data)
    expect(html).toContain(">1/2<small")
    expect(html).toContain('1,200 ft Cat copper')
    for (const t of ['>Recorded<', '>Not recorded<', 'CAM-02', 'IDF1-A-001', 'SW1 / 3', '12 / 370 W', '>Closets<', 'aria-label="SW1: 12 / 370 W PoE"']) expect(html).toContain(t)
    expect(html).toContain('/sites/p1/device-schedule?format=xlsx&amp;job=j1')
    expect(html).not.toContain('$')
  })
  it('says what is missing: no site, no expected devices, no closet', () => {
    expect(render(null, { ...job, property_id: null })).toContain('This job has no site yet. Set one on Overview.')
    const none = render({ ...data, slots: [], devices: [], cable: [] })
    expect(none).toContain('No devices expected yet.'); expect(none).not.toContain('>Closets<')
    expect(render({ ...data, devices: [{ ...cam, closet: '' }] })).toContain('No closets recorded on devices yet.')
  })
})
