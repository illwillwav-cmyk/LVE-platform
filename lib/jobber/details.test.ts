import { describe, expect, it } from 'vitest'
import { clientDetailSelection, historySelection, jobDetailsQuery, jobDetailsSelection, jobsSelection, parseJobDetails, parseClientDetails, parseHistory, parseJobs, propertyDetailSelection, type TypeInfo } from './details'

const f = (name: string, type: string, kind = 'SCALAR', list = false) => ({ name, type, kind, list })
const T = (name: string, fields: ReturnType<typeof f>[], possibleTypes: string[] = []): TypeInfo => ({ name, kind: possibleTypes.length ? 'UNION' : 'OBJECT', fields, possibleTypes })
// A small stand-in for Jobber's schema: no leadSource, tags as a connection, two custom-field types, quotes with amounts.
const schema: Record<string, TypeInfo> = {
  Client: T('Client', [f('firstName', 'String'), f('isLead', 'Boolean'), f('jobberWebUri', 'String'), f('billingAddress', 'Address', 'OBJECT'),
    f('emails', 'Email', 'OBJECT', true), f('tags', 'TagConnection', 'OBJECT'), f('customFields', 'CustomFieldUnion', 'UNION', true),
    f('quotes', 'QuoteConnection', 'OBJECT'), f('jobs', 'JobConnection', 'OBJECT')]),
  Address: T('Address', [f('street1', 'String'), f('city', 'String')]),
  Email: T('Email', [f('address', 'String'), f('description', 'String'), f('primary', 'Boolean')]),
  TagConnection: T('TagConnection', [f('nodes', 'Tag', 'OBJECT', true)]),
  Tag: T('Tag', [f('label', 'String')]),
  CustomFieldUnion: T('CustomFieldUnion', [], ['CustomFieldText', 'CustomFieldNumeric', 'CustomFieldLink']),
  CustomFieldText: T('CustomFieldText', [f('label', 'String'), f('valueText', 'String')]),
  CustomFieldNumeric: T('CustomFieldNumeric', [f('label', 'String'), f('valueNumeric', 'Float')]),
  CustomFieldLink: T('CustomFieldLink', [f('label', 'String'), f('valueLink', 'Link', 'OBJECT')]),
  Property: T('Property', [f('name', 'String'), f('isBillingAddress', 'Boolean')]),
  QuoteConnection: T('QuoteConnection', [f('nodes', 'Quote', 'OBJECT', true)]),
  Quote: T('Quote', [f('id', 'ID'), f('quoteNumber', 'String'), f('title', 'String'), f('quoteStatus', 'QuoteStatus', 'ENUM'),
    f('createdAt', 'ISO8601DateTime'), f('amounts', 'QuoteAmounts', 'OBJECT'), f('property', 'Property', 'OBJECT')]),
  QuoteAmounts: T('QuoteAmounts', [f('total', 'Float')]),
  JobConnection: T('JobConnection', [f('nodes', 'Job', 'OBJECT', true)]),
  Job: T('Job', [f('id', 'ID'), f('jobNumber', 'Int'), f('title', 'String'), f('startAt', 'ISO8601DateTime'), f('total', 'Float'),
    f('visits', 'VisitConnection', 'OBJECT')]),
  VisitConnection: T('VisitConnection', [f('nodes', 'Visit', 'OBJECT', true)]),
  Visit: T('Visit', [f('id', 'ID'), f('title', 'String'), f('startAt', 'ISO8601DateTime')]),
}
const lookup = async (n: string) => schema[n] ?? null

describe('Jobber detail selection', () => {
  it('asks only for fields the schema has, aliased so the basic fields are untouched', async () => {
    const sel = await clientDetailSelection(lookup)
    expect(sel).toContain('d_firstName: firstName')
    expect(sel).not.toContain('leadSource')            // not in this schema
    expect(sel).not.toContain('lastName')
    expect(sel).toContain('d_billing: billingAddress { street1 city }')
    expect(sel).toContain('d_emails: emails { address description primary }')
    expect(sel).toContain('d_tags: tags { nodes { label } }')
    // each custom-field type's value has its own alias; object values (links) are left out
    expect(sel).toContain('... on CustomFieldText { label v_CustomFieldText: valueText }')
    expect(sel).toContain('... on CustomFieldNumeric { label v_CustomFieldNumeric: valueNumeric }')
    expect(sel).not.toContain('CustomFieldLink')
    expect(await propertyDetailSelection(lookup)).toBe('d_name: name d_isBillingAddress: isBillingAddress')
  })

  it('is empty when Jobber offers none of the fields', async () => {
    expect(await clientDetailSelection(async () => null)).toBe('')
  })

  it('reads the details back, with the primary flags, labels and custom values', () => {
    expect(parseClientDetails({ id: 'c', name: 'x' })).toBeUndefined()
    const d = parseClientDetails({
      d_firstName: 'Dee', d_isLead: true, d_billing: { street1: '1 A St', city: 'Mesa' },
      d_emails: [{ address: 'a@x', description: 'Main', primary: true }, { address: '', primary: false }],
      d_tags: { nodes: [{ label: 'HOA' }] },
      d_custom: [{ __typename: 'CustomFieldText', label: 'Gate', v_CustomFieldText: '#12' }, { label: 'Empty', v_CustomFieldNumeric: null }],
    })!
    expect(d.firstName).toBe('Dee')
    expect(d.isLead).toBe(true)
    expect(d.billing).toEqual({ street1: '1 A St', street2: '', city: 'Mesa', province: '', postalCode: '', country: '' })
    expect(d.emails).toEqual([{ address: 'a@x', label: 'Main', primary: true }])
    expect(d.tags).toEqual(['HOA'])
    expect(d.customFields).toEqual([{ label: 'Gate', value: '#12' }])
  })
})

describe('Jobber history', () => {
  it('builds one client query with each kind and the visits of each job', async () => {
    const sel = await historySelection(lookup)
    expect(sel).toContain('h_quote: quotes(first: 50) { nodes { id h_number: quoteNumber h_title: title h_status: quoteStatus h_date: createdAt')
    expect(sel).toContain('h_amounts: amounts { total }')
    expect(sel).toContain('h_job: jobs(first: 50)')
    expect(sel).toContain('h_visits: visits(first: 10) { nodes { id h_title: title h_date: startAt } }')
    expect(sel).not.toContain('invoices')               // not in this schema
  })

  it('reads totals in cents, gives a visit its job\'s site, and sorts newest first', () => {
    const items = parseHistory({
      h_quote: { nodes: [{ id: 'q1', h_number: '9', h_title: 'Cams', h_status: 'APPROVED', h_date: '2026-01-02', h_amounts: { total: 2442.29 }, h_property: { id: 'p1' } }] },
      h_job: { nodes: [{ id: 'j1', h_number: 12, h_title: 'Install', h_date: '2026-02-01', h_total: 100, h_property: { id: 'p2' },
        h_visits: { nodes: [{ id: 'v1', h_title: 'Day 1', h_date: '2026-02-03' }] } }] },
    })
    expect(items.map((i) => i.id)).toEqual(['v1', 'j1', 'q1'])
    expect(items[2]).toMatchObject({ kind: 'quote', number: '9', status: 'approved', totalCents: 244229, propertyId: 'p1' })
    expect(items[1]).toMatchObject({ kind: 'job', number: '12', totalCents: 10000 })
    expect(items[0]).toMatchObject({ kind: 'visit', propertyId: 'p2', totalCents: null })
    expect(parseHistory(null)).toEqual([])
  })
})

describe('Jobber jobs and notes', () => {
  const noteNode = T('JobNote', [f('id', 'ID'), f('message', 'String'), f('createdAt', 'ISO8601DateTime'), f('createdBy', 'User', 'OBJECT')])
  const jobsSchema: Record<string, TypeInfo> = {
    Job: T('Job', [f('id', 'ID'), f('jobNumber', 'Int'), f('title', 'String'), f('jobStatus', 'JobStatus', 'ENUM'), f('instructions', 'String'),
      f('startAt', 'ISO8601DateTime'), f('endAt', 'ISO8601DateTime'), f('completedAt', 'ISO8601DateTime'), f('total', 'Float'),
      f('jobberWebUri', 'String'), f('updatedAt', 'ISO8601DateTime'), f('client', 'Client', 'OBJECT'), f('property', 'Property', 'OBJECT'),
      f('notes', 'NoteConnection', 'OBJECT'), f('visits', 'VisitConnection', 'OBJECT')]),
    Client: T('Client', [f('id', 'ID'), f('notes', 'NoteConnection', 'OBJECT')]),
    Property: T('Property', [f('id', 'ID')]),
    Visit: T('Visit', [f('id', 'ID'), f('notes', 'NoteConnection', 'OBJECT')]),
    VisitConnection: T('VisitConnection', [f('nodes', 'Visit', 'OBJECT', true)]),
    NoteConnection: T('NoteConnection', [f('nodes', 'JobNote', 'OBJECT', true)]),
    JobNote: noteNode,
    User: T('User', [f('name', 'String')]),
  }
  const jl = async (n: string) => jobsSchema[n] ?? null

  it('jobsSelection picks the note fields the schema offers', async () => {
    const { sel, skipped } = await jobsSelection(jl)
    expect(skipped).toEqual([])
    expect(sel).toContain('j_number: jobNumber')
    expect(sel).toContain('j_status: jobStatus')
    expect(sel).toContain('j_client: client { id }')
    expect(sel).toContain('j_notes: notes(first: 20) { nodes { id n_body: message n_at: createdAt n_by: createdBy { name } } }')
    expect(sel).toContain('j_visits: visits(first: 10) { nodes { id j_vnotes: notes(first: 10) {')
  })

  it('jobsSelection skips visit notes when Visit has no notes field', async () => {
    const { sel, skipped } = await jobsSelection(async (n) => (n === 'Visit' ? T('Visit', [f('id', 'ID')]) : jl(n)))
    expect(skipped).toEqual(['visit'])
    expect(sel).not.toContain('j_visits')
  })

  it('parseJobs gives null, not an empty string, for a missing timestamp', () => {
    const job = parseJobs({ id: 'J2', j_number: 1, j_start: '', j_end: '', j_completed: '', j_updated: '', j_client: { id: 'C1' },
      j_notes: { nodes: [{ id: 'N9', n_body: 'x', n_at: '' }] } })
    expect([job.startAt, job.endAt, job.completedAt, job.updatedAt, job.notes[0].createdAt]).toEqual([null, null, null, null, null])
  })

  it('parseJobs maps a raw job to JobberJob', () => {
    const job = parseJobs({ id: 'J1', j_number: 2298, j_title: 'Cams', j_status: 'REQUIRES_INVOICING', j_instructions: 'Gate code 1', j_start: '2026-11-01T10:00:00Z',
      j_end: null, j_completed: null, j_total: 468, j_url: 'https://j/1', j_updated: '2026-11-02T00:00:00Z', j_client: { id: 'C1' }, j_property: null,
      j_notes: { nodes: [{ id: 'N1', n_body: 'Call first', n_at: '2026-11-01T00:00:00Z', n_by: { name: 'Pat' } }, { id: 'N2', n_body: '' }] },
      j_visits: { nodes: [{ id: 'V1', j_vnotes: { nodes: [{ id: 'N3', n_body: 'Ladder needed' }] } }] } })
    expect(job).toMatchObject({ id: 'J1', number: 2298, status: 'requires_invoicing', totalCents: 46800, instructions: 'Gate code 1',
      clientId: 'C1', propertyId: null, endAt: null, url: 'https://j/1' })
    expect(job.notes).toEqual([
      { id: 'N1', kind: 'job', body: 'Call first', author: 'Pat', createdAt: '2026-11-01T00:00:00Z', url: 'https://j/1' },
      { id: 'N3', kind: 'visit', body: 'Ladder needed', author: '', createdAt: null, url: 'https://j/1' },
    ])
  })
})

describe('Jobber job details', () => {
  const conn = (name: string, node: string) => T(name, [f('nodes', node, 'OBJECT', true)])
  const detailSchema: Record<string, TypeInfo> = {
    Job: T('Job', [f('id', 'ID'), f('lineItems', 'LineConn', 'OBJECT'), f('visits', 'VisitConn', 'OBJECT'),
      f('timeSheetEntries', 'TimeConn', 'OBJECT'), f('expenses', 'ExpConn', 'OBJECT')]),
    LineConn: conn('LineConn', 'Line'),
    Line: T('Line', [f('id', 'ID'), f('name', 'String'), f('description', 'String'), f('quantity', 'Float'), f('unitPrice', 'Float'),
      f('totalPrice', 'Float'), f('taxable', 'Boolean')]),
    VisitConn: conn('VisitConn', 'Visit'),
    Visit: T('Visit', [f('id', 'ID'), f('title', 'String'), f('visitStatus', 'VisitStatus', 'ENUM'), f('startAt', 'ISO8601DateTime'),
      f('endAt', 'ISO8601DateTime'), f('completedAt', 'ISO8601DateTime'), f('assignedUsers', 'UserConn', 'OBJECT')]),
    UserConn: conn('UserConn', 'User'),
    User: T('User', [f('name', 'FullName', 'OBJECT')]),
    TimeConn: conn('TimeConn', 'Time'),
    Time: T('Time', [f('id', 'ID'), f('startAt', 'ISO8601DateTime'), f('endAt', 'ISO8601DateTime'), f('finalDuration', 'Int'), f('note', 'String'),
      f('user', 'User', 'OBJECT'), f('visit', 'Visit', 'OBJECT')]),
    ExpConn: conn('ExpConn', 'Exp'),
    Exp: T('Exp', [f('id', 'ID'), f('title', 'String'), f('description', 'String'), f('total', 'Float'), f('date', 'ISO8601DateTime'),
      f('enteredBy', 'User', 'OBJECT')]),
    FullName: T('FullName', [f('full', 'String')]),
  }
  const dl = async (n: string) => detailSchema[n] ?? null

  it('selects the four connections with the planned sizes', async () => {
    const { sel, skipped } = await jobDetailsSelection(dl)
    expect(skipped).toEqual([])
    expect(sel).toContain('d_items: lineItems(first: 30)')
    expect(sel).toContain('d_visits: visits(first: 10)')
    expect(sel).toContain('assignedUsers(first: 3)')
    expect(sel).toContain('d_times: timeSheetEntries(first: 30)')
    expect(sel).toContain('d_expenses: expenses(first: 10)')
    expect(sel).toContain('t_secs: finalDuration')
    expect(sel).toContain('t_visit: visit { id }')
  })

  it('asks whether each list has more when the connection offers pageInfo', async () => {
    const withPage = async (n: string) => {
      if (n === 'PageInfo') return T('PageInfo', [f('hasNextPage', 'Boolean')])
      const t = await dl(n)
      return t && n.endsWith('Conn') ? T(n, [...t.fields, f('pageInfo', 'PageInfo', 'OBJECT')]) : t
    }
    const { sel } = await jobDetailsSelection(withPage)
    expect(sel.split(' } pageInfo { hasNextPage } }').length - 1).toBe(4)
    expect((await jobDetailsSelection(dl)).sel).not.toContain('pageInfo')
  })

  it('marks a job partial for each list Jobber says has more, and keeps a date-only expense on its day', () => {
    const d = parseJobDetails({ id: 'J4', d_times: { nodes: [], pageInfo: { hasNextPage: true } }, d_visits: { nodes: [], pageInfo: { hasNextPage: false } },
      d_expenses: { nodes: [{ id: 'E2', x_date: '2026-11-05' }], pageInfo: { hasNextPage: true } } })
    expect(d.partial).toEqual(['time sheets', 'expenses'])
    expect(d.expenses[0].date).toBe('2026-11-05T12:00:00Z')
  })

  it('skips a missing connection and names it in plain words', async () => {
    const noTime = async (n: string) => (n === 'Job' ? T('Job', detailSchema.Job.fields.filter((x) => x.name !== 'timeSheetEntries')) : dl(n))
    const r = await jobDetailsSelection(noTime)
    expect(r.skipped).toEqual(['time sheets'])
    expect(r.sel).not.toContain('timeSheetEntries')
    expect((await jobDetailsSelection(async () => null)).skipped).toEqual(['line items', 'visits', 'time sheets', 'expenses'])
  })

  it('fetches by nodes(ids:) when offered, else by job(id:) aliases', () => {
    expect(jobDetailsQuery(['a', 'b'], 'a: b', true).query).toContain('nodes(ids: $ids) { ... on Job { id a: b } }')
    const q = jobDetailsQuery(['a', 'b'], 'a: b', false)
    expect(q.query).toContain('j0: job(id: $id0) { id a: b } j1: job(id: $id1) { id a: b }')
    expect(q.variables).toEqual({ id0: 'a', id1: 'b' })
  })

  it('parses a raw job to cents, minutes and null timestamps', () => {
    const d = parseJobDetails({ id: 'J1',
      d_items: { nodes: [{ id: 'L1', li_name: 'Cam', li_desc: null, li_qty: 2, li_unit: 100.5, li_total: 201, li_taxable: true }] },
      d_visits: { nodes: [{ id: 'V1', v_title: 'Day 1', v_status: 'COMPLETED', v_start: '2026-11-01T10:00:00Z', v_end: '', v_completed: '',
        v_users: { nodes: [{ u_name: { full: 'Pat Lee' } }, { u_name: 'Sam' }, { u_name: '' }] } }] },
      d_times: { nodes: [{ id: 'T1', t_user: { u_name: { full: 'Pat Lee' } }, t_start: '2026-11-01T10:00:00Z', t_end: '', t_secs: 5400, t_note: 'n', t_visit: { id: 'V1' } },
        { id: 'T2', t_start: '2026-11-01T10:00:00Z', t_end: '2026-11-01T11:30:00Z', t_visit: null }] },
      d_expenses: { nodes: [{ id: 'E1', x_title: 'Wire', x_total: 19.99, x_date: '', x_by: { u_name: 'Sam' } }] } })
    expect(d.lineItems).toEqual([{ id: 'L1', name: 'Cam', description: '', quantity: 2, unitPriceCents: 10050, totalCents: 20100, taxable: true }])
    expect(d.visits[0]).toEqual({ id: 'V1', title: 'Day 1', status: 'completed', startAt: '2026-11-01T10:00:00Z', endAt: null, completedAt: null, assignees: ['Pat Lee', 'Sam'] })
    expect(d.timeEntries[0]).toEqual({ id: 'T1', userName: 'Pat Lee', startAt: '2026-11-01T10:00:00Z', endAt: null, minutes: 90, note: 'n', visitId: 'V1' })
    expect(d.timeEntries[1]).toMatchObject({ minutes: 90, endAt: '2026-11-01T11:30:00Z', visitId: null, note: '', userName: '' })
    expect(d.expenses).toEqual([{ id: 'E1', title: 'Wire', description: '', totalCents: 1999, date: null, enteredBy: 'Sam' }])
    expect(parseJobDetails({ id: 'J2' })).toEqual({ jobId: 'J2', partial: [], lineItems: [], visits: [], timeEntries: [], expenses: [] })
  })

  it('gives minutes: null for a running time entry with zero duration and no endAt', () => {
    const d = parseJobDetails({
      id: 'J3',
      d_times: {
        nodes: [
          { id: 'T_run_secs', t_start: '2026-11-01T10:00:00Z', t_end: null, t_secs: 0 },
          { id: 'T_run_mins', t_start: '2026-11-01T10:00:00Z', t_end: '', t_mins: 0 },
          { id: 'T_done_zero', t_start: '2026-11-01T10:00:00Z', t_end: '2026-11-01T10:00:00Z', t_secs: 0 },
        ],
      },
    })
    expect(d.timeEntries.map((t) => [t.id, t.minutes])).toEqual([
      ['T_run_secs', null],
      ['T_run_mins', null],
      ['T_done_zero', 0],
    ])
  })
})
