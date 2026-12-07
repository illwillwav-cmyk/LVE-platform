import { describe, expect, it } from 'vitest'
import { decipherScopeToTasks, sanitizeCrewText, type JobMaterialRow } from '@/lib/task-scope'

function mat(overrides: Partial<JobMaterialRow> & { id: string; description: string }): JobMaterialRow {
  return {
    created_at: '2026-11-27T00:00:00Z',
    job_id: 'job-1',
    task_id: null,
    item_id: null,
    manufacturer: '',
    part_number: '',
    unit: 'ea',
    quantity: 1,
    sort_order: 1,
    cable_kind: null,
    device_type: null,
    ordered_at: null,
    ordered_by: null,
    ordered_by_name: '',
    ordered_note: '',
    ...overrides,
  }
}

describe('sanitizeCrewText', () => {
  it('strips dollar figures, hourly rates, and markup language', () => {
    expect(sanitizeCrewText('Install 2x ANV-L7012R cameras ($195.85 each) @ $156.00/hr with 25% markup')).toBe(
      'Install 2x ANV-L7012R cameras (each) with',
    )
    expect(sanitizeCrewText('Base Sell: $2,963.47 — Pull 3/4" EMT conduit')).toBe('— Pull 3/4" EMT conduit')
  })
})

describe('decipherScopeToTasks', () => {
  const sampleMaterials: JobMaterialRow[] = [
    mat({ id: 'm1', description: '3/4" EMT Conduit 10ft', part_number: 'EMT-075', unit: 'ea', quantity: 6 }),
    mat({ id: 'm2', description: 'Cat6 Outdoor Shielded Cable', part_number: 'CAT6-OSP', unit: 'ft', quantity: 500 }),
    mat({ id: 'm3', description: 'Hanwha 4MP Dome Camera', manufacturer: 'Hanwha', part_number: 'ANV-L7012R', unit: 'ea', quantity: 2 }),
    mat({ id: 'm4', description: 'Hanwha Backbox Mount', manufacturer: 'Hanwha', part_number: 'SBV-138B', unit: 'ea', quantity: 2 }),
    mat({ id: 'm5', description: '8-Port PoE Switch', manufacturer: 'Ubiquiti', part_number: 'USW-8-POE', unit: 'ea', quantity: 1 }),
  ]

  it('parses scope bullets, skips exclusions, strips prices, and auto-links matching line items', () => {
    const scope = `
      SCOPE OF WORK:
      - Run 3/4" EMT conduit and pull Cat6 cable to Barn 1 camera drops ($450.00)
      - Mount and aim 2x ANV-L7012R dome cameras with backboxes
      EXCLUSIONS:
      - Customer provides 120V power
    `
    const tasks = decipherScopeToTasks(scope, sampleMaterials, 'smart')

    // Exclusions are ignored
    expect(tasks.some((t) => /120v power/i.test(t.title))).toBe(false)
    // Prices are stripped
    expect(tasks.every((t) => !t.title.includes('$') && !t.description.includes('$'))).toBe(true)

    const conduitTask = tasks.find((t) => /conduit/i.test(t.title))
    expect(conduitTask).toBeDefined()
    expect(conduitTask!.materialIds).toContain('m1')
    expect(conduitTask!.materialIds).toContain('m2')

    const cameraTask = tasks.find((t) => /ANV-L7012R/i.test(t.title))
    expect(cameraTask).toBeDefined()
    expect(cameraTask!.materialIds).toContain('m3')
    expect(cameraTask!.materialIds).toContain('m4')
    expect(cameraTask!.requires_photo).toBe(true)

    // Uncovered head-end material (PoE switch) gets a phase task in smart mode
    const headEndTask = tasks.find((t) => /head-end/i.test(t.title))
    expect(headEndTask).toBeDefined()
    expect(headEndTask!.materialIds).toContain('m5')
  })

  it('groups materials into installation phases when scope text is empty', () => {
    const tasks = decipherScopeToTasks('', sampleMaterials, 'phases')
    expect(tasks.map((t) => t.key)).toEqual([
      'phase-rough-in',
      'phase-devices',
      'phase-head-end',
      'closeout-test',
    ])
    expect(tasks[0].materialIds).toEqual(['m1', 'm2'])
    expect(tasks[1].materialIds).toEqual(['m3', 'm4'])
    expect(tasks[2].materialIds).toEqual(['m5'])
  })

  it('ignores zero or negative deduct material lines', () => {
    const deducts = [
      mat({ id: 'm1', description: 'Camera', quantity: 2 }),
      mat({ id: 'm2', description: 'Deduct Camera', quantity: -1 }),
    ]
    const tasks = decipherScopeToTasks('', deducts, 'phases')
    const allLinked = tasks.flatMap((t) => t.materialIds)
    expect(allLinked).toEqual(['m1'])
  })
})
