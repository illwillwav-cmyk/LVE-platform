import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ForbiddenError, requireOffice } from '@/lib/auth'
import { createRfi, deleteRfi, deleteRfiTemplate, listRfiTemplates, renameRfiTemplate, rfiLibrary, saveRfi, saveRfiTemplate, sendRfi, setRfiCode } from './actions'

// No View as cookie: the actions' read-only guard lets them through (lib/view-as-guard.test.ts covers it).
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => undefined }) }))
vi.mock('@/lib/auth', () => {
  class ForbiddenError extends Error {}
  return { ForbiddenError, requireOffice: vi.fn() }
})

// One canned answer per table; every chain method returns the same thenable, so any query shape resolves to it.
const t = vi.hoisted(() => ({
  results: {} as Record<string, { data: unknown; error: { code?: string; message: string } | null }>,
  queue: {} as Record<string, { data: unknown; error: null }[]>, // answered first, in order, before results
  calls: [] as unknown[][], rpc: { data: 'ALV-RFI-AC-001' as unknown, error: null as { message: string } | null },
}))
function chain(table: string): unknown {
  const p: unknown = new Proxy(() => undefined, {
    get: (_, k) => {
      if (k === 'then') return (res: (v: unknown) => unknown) => res(t.queue[table]?.shift() ?? t.results[table] ?? { data: null, error: null })
      return (...a: unknown[]) => (t.calls.push([table, k, ...a]), p)
    },
  })
  return p
}
const db = {
  from: (table: string) => chain(table),
  rpc: vi.fn(async (...a: unknown[]) => (t.calls.push(['rpc', ...a]), t.rpc)),
  auth: { getUser: async () => ({ data: { user: { email: 'me@alv.test' } } }) },
}
const parent = { data: { customer_id: 'c1', title: 'Lobby', estimate_number: 7, customer: { name: 'Pat', company_name: 'Acme' }, property: null }, error: null }
const q = { id: 'q1', text: 'Which?', detail: '', choices: ['a', 'b'] }
const row = { id: 'r1', status: 'draft', estimate_id: 'e1', job_id: null, customer_id: 'c1', subject: 'Door', sections: [{ id: 's1', title: '', questions: [q] }], to_text: '', from_text: '', contact_text: '', project_text: '', site_text: '', job_no_text: '', response_needed_by: null, cost_impact: null, schedule_impact: null, background: '', responsibility: '' }

beforeEach(() => {
  t.results = {}; t.queue = {}; t.calls = []; t.rpc = { data: 'ALV-RFI-AC-001', error: null }; db.rpc.mockClear()
  process.env.NEXT_PUBLIC_SITE_URL = 'https://lve.test'
  vi.mocked(requireOffice).mockResolvedValue({ supabase: db as never, userId: 'u1' })
})

describe('refusals', () => {
  it('turns away a caller who is not office', async () => {
    vi.mocked(requireOffice).mockRejectedValue(new ForbiddenError())
    for (const r of [await createRfi({ estimateId: 'e1' }), await saveRfi('r1', {}), await deleteRfi('r1'), await setRfiCode('c1', 'AC'), await sendRfi('r1')])
      expect(r).toEqual({ ok: false, message: expect.any(String) })
    expect(t.calls).toEqual([])
  })
})

describe('createRfi', () => {
  it('fills the header from the estimate and this user\'s latest RFI, and returns the new id', async () => {
    t.results.estimates = parent
    t.results.rfis = { data: { id: 'new1', from_text: 'Me', contact_text: 'me@x' }, error: null }
    expect(await createRfi({ estimateId: 'e1' })).toEqual({ ok: true, id: 'new1' })
    const insert = t.calls.find((c) => c[0] === 'rfis' && c[1] === 'insert')![2] as Record<string, unknown>
    expect(insert).toMatchObject({ estimate_id: 'e1', customer_id: 'c1', to_text: 'Acme, Attn: Pat', job_no_text: 'E-7', project_text: 'Lobby', from_text: 'Me' })
  })
  it('copies a sent RFI under the parent\'s current customer, not the source\'s', async () => {
    t.results.estimates = parent
    t.results.rfis = { data: { ...row, id: 'new1', customer_id: 'old' }, error: null }
    expect(await createRfi({ copyFrom: 'r1' })).toEqual({ ok: true, id: 'new1' })
    const insert = t.calls.find((c) => c[0] === 'rfis' && c[1] === 'insert')![2] as Record<string, unknown>
    expect(insert).toMatchObject({ estimate_id: 'e1', customer_id: 'c1', subject: 'Door' })
  })
  it('needs exactly one parent', async () => {
    expect(await createRfi({})).toEqual({ ok: false, message: expect.any(String) })
  })
  const insertOf = () => t.calls.find((c) => c[0] === 'rfis' && c[1] === 'insert')![2] as Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any
  const tpl = { data: { background: 'bg', responsibility: 'ALV: wire', sections: [{ id: 's1', title: 'A', questions: [q] }] }, error: null }
  it('fills from a template with new question ids and keeps the header fill', async () => {
    t.results.estimates = parent
    t.results.rfi_templates = tpl
    t.queue.rfis = [{ data: { from_text: 'Me', contact_text: 'me@x' }, error: null }, { data: { id: 'new1' }, error: null }]
    expect(await createRfi({ estimateId: 'e1', templateId: 't1' })).toEqual({ ok: true, id: 'new1' })
    const i = insertOf()
    expect(i).toMatchObject({ to_text: 'Acme, Attn: Pat', background: 'bg', responsibility: 'ALV: wire' })
    expect(i.sections[0].questions[0]).toMatchObject({ text: 'Which?', choices: ['a', 'b'] })
    expect(i.sections[0].questions[0].id).not.toBe('q1')
  })
  it('says so when the template is gone', async () => {
    t.results.estimates = parent
    expect(await createRfi({ estimateId: 'e1', templateId: 't1' })).toEqual({ ok: false, message: 'That template was not found.' })
  })
  it('falls back to the last responsibility when the template has none', async () => {
    t.results.estimates = parent
    t.results.rfi_templates = { data: { ...tpl.data, responsibility: '  ' }, error: null }
    t.queue.rfis = [{ data: { from_text: 'Me', contact_text: 'm' }, error: null }, { data: { responsibility: 'GC: drill' }, error: null }, { data: { id: 'new1' }, error: null }]
    await createRfi({ estimateId: 'e1', templateId: 't1' })
    expect(insertOf().responsibility).toBe('GC: drill')
  })
  it('copies the last responsibility onto a blank RFI', async () => {
    t.results.estimates = parent
    t.queue.rfis = [{ data: null, error: null }, { data: { responsibility: 'GC: drill' }, error: null }, { data: { id: 'new1' }, error: null }]
    await createRfi({ estimateId: 'e1' })
    expect(insertOf().responsibility).toBe('GC: drill')
  })
})

describe('saveRfiTemplate', () => {
  const draft = { ...row, background: 'live bg', responsibility: 'live', snapshot: null }
  const sent = { ...row, status: 'sent', sections: [], snapshot: { background: 'snap bg', responsibility: 'snap', sections: [{ id: 's', title: '', questions: [q] }] } }
  const insertOf = () => t.calls.find((c) => c[0] === 'rfi_templates' && c[1] === 'insert')![2] as Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any
  it('saves a draft from its live rows under the trimmed name', async () => {
    t.queue.rfis = [{ data: draft, error: null }]
    t.results.rfi_templates = { data: { id: 't1' }, error: null }
    expect(await saveRfiTemplate('r1', '  Door  ')).toEqual({ ok: true, id: 't1' })
    expect(insertOf()).toMatchObject({ name: 'Door', background: 'live bg', responsibility: 'live', created_by: 'u1' })
    expect(insertOf().sections[0].questions[0].id).toBe('q1')
  })
  it('takes sections from the snapshot once sent', async () => {
    t.queue.rfis = [{ data: sent, error: null }]
    t.results.rfi_templates = { data: { id: 't1' }, error: null }
    await saveRfiTemplate('r1', 'Door')
    expect(insertOf()).toMatchObject({ background: 'snap bg', responsibility: 'snap' })
    expect(insertOf().sections).toHaveLength(1)
  })
  it('refuses an empty name', async () => {
    expect(await saveRfiTemplate('r1', '   ')).toMatchObject({ ok: false })
    expect(t.calls).toEqual([])
  })
  it('words a case-only clash', async () => {
    t.queue.rfis = [{ data: draft, error: null }]
    t.results.rfi_templates = { data: null, error: { code: '23505', message: 'dup' } }
    expect(await saveRfiTemplate('r1', 'door')).toEqual({ ok: false, message: 'A template named "door" already exists.', clash: true })
  })
  it('overwrites the existing template on replace', async () => {
    t.queue.rfis = [{ data: draft, error: null }]
    t.queue.rfi_templates = [{ data: null, error: { code: '23505', message: 'dup' } } as never, { data: { id: 't9' }, error: null }, { data: { id: 't9' }, error: null }]
    expect(await saveRfiTemplate('r1', 'door', true)).toEqual({ ok: true, id: 't9' })
    const up = t.calls.find((c) => c[0] === 'rfi_templates' && c[1] === 'update')!
    expect(up[2]).toMatchObject({ name: 'door', background: 'live bg' })
    expect(t.calls).toContainEqual(['rfi_templates', 'ilike', 'name', 'door'])
  })
})

describe('template admin', () => {
  it('renames, trimmed, and words a clash', async () => {
    t.results.rfi_templates = { data: [{ id: 't1' }], error: null }
    expect(await renameRfiTemplate('t1', ' New ')).toEqual({ ok: true })
    expect(t.calls.find((c) => c[1] === 'update')![2]).toEqual({ name: 'New' })
    t.results.rfi_templates = { data: null, error: { code: '23505', message: 'dup' } }
    expect(await renameRfiTemplate('t1', 'new')).toEqual({ ok: false, message: 'A template named "new" already exists.' })
  })
  it('deletes and lists', async () => {
    expect(await deleteRfiTemplate('t1')).toEqual({ ok: true })
    t.results.rfi_templates = { data: [{ id: 't1', name: 'A', created_at: 'x' }], error: null }
    expect(await listRfiTemplates()).toEqual({ ok: true, templates: [{ id: 't1', name: 'A', created_at: 'x' }] })
  })
  it('turns away non-office', async () => {
    vi.mocked(requireOffice).mockRejectedValue(new ForbiddenError())
    for (const r of [await saveRfiTemplate('r1', 'x'), await renameRfiTemplate('t', 'x'), await deleteRfiTemplate('t'), await listRfiTemplates(), await rfiLibrary()])
      expect(r).toMatchObject({ ok: false })
    expect(t.calls).toEqual([])
  })
})

describe('rfiLibrary', () => {
  it('gathers sent/answered snapshots and templates, newest first, distinct, with ids kept', async () => {
    const mk = (id: string, text: string) => ({ id, text, detail: '', choices: [] })
    t.results.rfis = { data: [
      { sent_at: '2026-03-01', created_at: '2026-01-01', snapshot: { responsibility: 'ALV: wire\nGC: drill', sections: [{ id: 's', title: '', questions: [mk('a', 'Power?'), mk('b', ' ')] }] } },
      { sent_at: '2026-01-01', created_at: '2026-01-01', snapshot: { responsibility: 'alv: WIRE', sections: [{ id: 's', title: '', questions: [mk('c', ' power? ')] }] } },
    ], error: null }
    t.results.rfi_templates = { data: [{ created_at: '2026-02-01', responsibility: 'IT: ports', sections: [{ id: 's', title: '', questions: [mk('d', 'Height?')] }] }], error: null }
    const r = await rfiLibrary()
    expect(r).toMatchObject({ ok: true })
    if (!r.ok) return
    expect(r.questions.map((x) => x.id)).toEqual(['a', 'd'])
    expect(r.lines).toEqual([{ who: 'ALV', what: 'wire' }, { who: 'GC', what: 'drill' }, { who: 'IT', what: 'ports' }])
    expect(t.calls).toContainEqual(['rfis', 'in', 'status', ['sent', 'answered']])
  })
})

describe('saveRfi', () => {
  it('refuses a key outside the editable set', async () => {
    expect(await saveRfi('r1', { status: 'sent' } as never)).toEqual({ ok: false, message: 'Cannot change status.' })
    expect(t.calls).toEqual([])
  })
  it('refuses a question with too many choices', async () => {
    const bad = [{ id: 's', title: '', questions: [{ ...q, choices: ['1', '2', '3', '4', '5', '6', '7'] }] }]
    expect(await saveRfi('r1', { sections: bad })).toMatchObject({ ok: false })
  })
  it('says so when no draft was updated', async () => {
    t.results.rfis = { data: [], error: null }
    expect(await saveRfi('r1', { subject: 'x' })).toEqual({ ok: false, message: 'Only a draft can be edited.' })
  })
})

describe('deleteRfi', () => {
  it('refuses a sent RFI (RLS returns no rows)', async () => {
    t.results.rfis = { data: [], error: null }
    expect(await deleteRfi('r1')).toEqual({ ok: false, message: 'Only a draft can be deleted.' })
  })
})

describe('setRfiCode', () => {
  it('refuses a malformed code without writing', async () => {
    expect(await setRfiCode('c1', 'x')).toMatchObject({ ok: false })
    expect(t.calls).toEqual([])
  })
  it('names the other customer on a unique clash', async () => {
    t.results.customers = { data: null, error: { code: '23505', message: 'dup' } }
    // the second customers read (the owner) resolves to the same canned answer, so give the lookup its own shape
    t.results.customers = { data: { name: 'Beta', company_name: 'Beta Co' }, error: { code: '23505', message: 'dup' } }
    expect(await setRfiCode('c1', 'AC')).toEqual({ ok: false, message: 'AC is used by Beta Co; choose another.' })
  })
  it('refuses a code already issued on another customer\'s RFI', async () => {
    t.results.customers = { data: null, error: { message: 'code already used on an RFI' } }
    expect(await setRfiCode('c1', 'AC')).toEqual({ ok: false, message: 'AC is already on another customer\'s RFI; choose another.' })
  })
})

describe('sendRfi', () => {
  it('stops before the RPC when there are no questions', async () => {
    t.results.rfis = { data: { ...row, sections: [] }, error: null }
    expect(await sendRfi('r1')).toEqual({ ok: false, message: 'Add at least one question.' })
    expect(db.rpc).not.toHaveBeenCalled()
  })
  it('returns the number and a /r/ link', async () => {
    t.results.rfis = { data: row, error: null }
    t.results.estimates = parent
    const r = await sendRfi('r1')
    expect(r).toMatchObject({ ok: true, number: 'ALV-RFI-AC-001' })
    expect(r.ok && r.url).toMatch(/^https:\/\/lve\.test\/r\/[A-Za-z0-9_-]{43}$/)
    const args = db.rpc.mock.calls[0] as unknown[]
    expect(args[0]).toBe('send_rfi')
    expect(args[1]).toMatchObject({ p_rfi: 'r1', p_snapshot: { subject: 'Door', customerLine: 'Acme' } })
  })
  it('moves the draft to the parent\'s current customer before numbering', async () => {
    t.queue.rfis = [{ data: { ...row, customer_id: 'old' }, error: null }, { data: [{ id: 'r1' }], error: null }]
    t.results.estimates = parent
    expect(await sendRfi('r1')).toMatchObject({ ok: true })
    const at = t.calls.findIndex((c) => c[0] === 'rfis' && c[1] === 'update')
    expect(t.calls[at][2]).toEqual({ customer_id: 'c1' })
    expect(at).toBeLessThan(t.calls.findIndex((c) => c[0] === 'rpc'))
  })
  it('leaves the customer alone when it still matches', async () => {
    t.results.rfis = { data: { ...row, customer_id: 'c1' }, error: null }
    t.results.estimates = parent
    expect(await sendRfi('r1')).toMatchObject({ ok: true })
    expect(t.calls.some((c) => c[0] === 'rfis' && c[1] === 'update')).toBe(false)
  })
  it.each([
    ['customer has no RFI code', "Set the customer's RFI code first."],
    ['RFI number already used', 'That RFI number is already used. Change the customer\'s RFI code.'],
    ['rfi is not a draft', 'This RFI was already sent.'],
  ])('words the refusal %s', async (message, words) => {
    t.results.rfis = { data: row, error: null }
    t.results.estimates = parent
    t.rpc = { data: null, error: { message } }
    expect(await sendRfi('r1')).toEqual({ ok: false, message: words })
  })
})
