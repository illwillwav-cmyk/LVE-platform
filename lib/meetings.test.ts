import { describe, expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/database.types'
import { importReport, importSummary, pairUpload, parseActionsFile, pdfMismatch } from '@/lib/meetings'

const good = JSON.stringify({
  schema: 'alv-lve-actions/v1',
  source: { report: 'DAILY OPERATIONS REPORT', reportType: 'daily-ops', reportDate: '2026-12-10', file: 'ALV-Daily-Ops-2026-12-10.pdf' },
  generatedAt: '2026-12-10T17:24:22.433Z',
  items: [
    { id: 'ALV-Daily-Ops-2026-12-10-A01', title: 'Send Eli the site documentation template.', owner: { name: 'Alex Lead', email: 'alex@acme-lv.test', org: 'ALV' },
      owners: [{ name: 'Alex Lead', email: 'alex@acme-lv.test', org: 'ALV' }], due: '2026-12-10', dueText: 'Today', site: 'Springfield', client: 'Clover Farms', priority: 'high', status: 'open' },
    { id: 'ALV-Daily-Ops-2026-12-10-A05', title: 'Take over the North walk from Sam.', owner: { name: 'Alex Lead', email: 'alex@acme-lv.test', org: 'ALV' },
      owners: [{ name: 'Alex Lead', email: 'alex@acme-lv.test', org: 'ALV' }], due: null, dueText: "When Sam's email to Pat goes out", site: 'North walk', client: null, priority: null, status: 'open' },
  ],
})

describe('parseActionsFile', () => {
  it('reads a report\'s action list', () => {
    const r = parseActionsFile(good)
    expect(r.ok && r.payload.items.map((i) => i.id)).toEqual(['ALV-Daily-Ops-2026-12-10-A01', 'ALV-Daily-Ops-2026-12-10-A05'])
  })
  it('refuses a file that is not JSON', () => expect(parseActionsFile('{')).toEqual({ ok: false, message: "That file isn't readable JSON." }))
  it('refuses another schema', () =>
    expect(parseActionsFile('{"schema":"x","items":[]}')).toEqual({ ok: false, message: "That file isn't an LVE action list (alv-lve-actions/v1)." }))
  it('refuses an item with no id or title', () => {
    const bad = JSON.parse(good)
    bad.items[1].id = ' '
    expect(parseActionsFile(JSON.stringify(bad))).toEqual({ ok: false, message: 'Item 2 has no id or title.' })
  })
})

describe('pairUpload', () => {
  const f = (name: string) => new File(['x'], name)
  it('pairs a JSON and a PDF in either order', () => {
    const r = pairUpload([f('a.pdf'), f('a.actions.json')])
    expect([r.json?.name, r.pdf?.name, r.message]).toEqual(['a.actions.json', 'a.pdf', undefined])
  })
  it('takes the JSON alone', () => expect(pairUpload([f('a.actions.json')]).pdf).toBeNull())
  it('asks for the JSON when only a PDF is picked', () => expect(pairUpload([f('a.pdf')]).message).toBe('Add the .actions.json file too.'))
  it('takes one report at a time', () => expect(pairUpload([f('a.json'), f('b.json')]).message).toBe('Pick one report at a time.'))
})

it('sums up an import', () => {
  expect(importSummary({ report_id: 'r', new: 12, updated: 2, matched: 3, missing: ['Kim Hale', 'Eli Higginbotham'] }))
    .toBe('14 items: 12 new, 2 updated. Not in LVE yet: Kim Hale, Eli Higginbotham.')
  expect(importSummary({ report_id: 'r', new: 1, updated: 0, matched: 1, missing: [] })).toBe('1 item: 1 new, 0 updated.')
})

describe('parseActionsFile refuses what the database would choke on, in plain words', () => {
  const with_ = (f: (j: any) => void) => { const j = JSON.parse(good); f(j); return parseActionsFile(JSON.stringify(j)) }   // eslint-disable-line @typescript-eslint/no-explicit-any
  it('a due that is not a date', () => expect(with_((j) => { j.items[1].due = 'Friday' })).toEqual({ ok: false, message: 'Item 2 has a due date that isn\'t a date ("Friday").' }))
  it('a report date that is not a date', () => expect(with_((j) => { j.source.reportDate = 'Dec 10' })).toEqual({ ok: false, message: 'The report date isn\'t a date ("Dec 10").' }))
  it('an unknown priority', () => expect(with_((j) => { j.items[0].priority = 'urgent' })).toEqual({ ok: false, message: 'Item 1 has an unknown priority ("urgent").' }))
  it('owners that are not a list', () => expect(with_((j) => { j.items[0].owners = 'Alex' })).toEqual({ ok: false, message: 'Item 1 has a bad owners list.' }))
  it('a bad generatedAt', () => expect(with_((j) => { j.generatedAt = 'today' })).toEqual({ ok: false, message: "That file isn't an LVE action list (alv-lve-actions/v1)." }))
})

describe('pdfMismatch', () => {
  const r = parseActionsFile(good)
  const payload = r.ok ? r.payload : null!
  it('accepts the report\'s own PDF', () => expect(pdfMismatch(new File(['x'], 'ALV-Daily-Ops-2026-12-10.pdf'), payload)).toBeNull())
  it('refuses another meeting\'s PDF', () =>
    expect(pdfMismatch(new File(['x'], 'ALV-Clover-Security-Mtg-2026-12-10.pdf'), payload)).toBe("That PDF isn't ALV-Daily-Ops-2026-12-10.pdf."))
})

it('keeps the import when only the PDF fails, and says so', async () => {
  const db = {
    rpc: async () => ({ data: { report_id: 'r1', new: 2, updated: 0, matched: 1, missing: [] }, error: null }),
    storage: { from: () => ({ upload: async () => ({ data: null, error: new Error('Payload too large') }) }) },
  } as unknown as SupabaseClient<Database>
  const r = parseActionsFile(good)
  const out = await importReport(db, r.ok ? r.payload : null!, new File(['x'], 'ALV-Daily-Ops-2026-12-10.pdf'))
  expect(out).toMatchObject({ report_id: 'r1', new: 2, pdfError: 'Payload too large' })
  expect(importSummary(out)).toBe("2 items: 2 new, 0 updated. The PDF didn't upload (Payload too large): use Add PDF on the report.")
})
