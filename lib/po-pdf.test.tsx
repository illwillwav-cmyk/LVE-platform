import type { ReactNode } from 'react'
import { describe, expect, it } from 'vitest'
import { poPdfDocument, renderPoPdf, type PoPdfData } from './po-pdf'

const isPdf = (b: Buffer) => b.subarray(0, 5).toString() === '%PDF-'

const texts = (n: ReactNode): string[] => {
  if (typeof n === 'string' || typeof n === 'number') return [String(n)]
  if (Array.isArray(n)) return n.flatMap(texts)
  const props = (n as { props?: { children?: ReactNode } } | null)?.props
  return props ? texts(props.children) : []
}

const sample: PoPdfData = {
  company: {
    name: 'Your Company',
    address: '100 Main St, Phoenix, AZ',
    phone: '480-555-0100',
    email: 'office@example.com',
  },
  poNumber: 'PO-2041',
  date: 'Nov 28, 2026',
  vendor: { name: 'ADI', email: 'orders@adi.test' },
  job: { label: 'J-1001', title: 'Sample Clinic', customerName: 'Acme Health' },
  shipTo: 'Will call',
  expectedDate: '2026-12-05',
  notes: 'Call ahead for dock access',
  lines: [
    {
      manufacturer: 'Axis',
      partNumber: 'P3245-V',
      description: 'Dome camera',
      quantity: 4,
      unit: 'ea',
      unitCostCents: 18950,
      extCents: 75800,
    },
    {
      manufacturer: 'Belden',
      partNumber: 'CAT6-PL',
      description: 'Cat6 plenum box',
      quantity: 2,
      unit: 'box',
      unitCostCents: 25000,
      extCents: 50000,
    },
  ],
  totalCents: 125800,
}

describe('po pdf', () => {
  it('renders a non-empty PDF buffer', async () => {
    const buf = await renderPoPdf(sample)
    expect(isPdf(buf)).toBe(true)
    expect(buf.length).toBeGreaterThan(2000)
  })

  it('includes PO number, vendor, ship-to (Will call), part numbers, and formatted total', () => {
    const all = texts(poPdfDocument(sample)).join('\n')
    expect(all).toContain('PO-2041')
    expect(all).toContain('ADI')
    expect(all).toContain('Will call')
    expect(all).toContain('P3245-V')
    expect(all).toContain('CAT6-PL')
    expect(all).toContain('$1,258.00')
  })
})
