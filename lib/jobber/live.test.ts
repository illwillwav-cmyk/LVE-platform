import { describe, expect, it, vi } from 'vitest'
import { createLiveJobberClient, DETAILS_PAGE_SIZE } from './live'
import { JobberQuoteUpdateUnsupported } from './quote'

// Canned replies follow the GraphQL shapes in live.ts, which are UNVERIFIED until Task 18.
const cost = { requestedQueryCost: 100, throttleStatus: { currentlyAvailable: 9000, restoreRate: 500 } }
const reply = (data: unknown) => Response.json({ data, extensions: { cost } })
const productsReply = () => reply({
  productOrServices: {
    nodes: [{ id: 'p1', name: 'Cat6', description: null, category: 'PRODUCT', internalUnitCost: 0.185, defaultUnitCost: 0.45 }],
    pageInfo: { hasNextPage: true, endCursor: 'c1' },
  },
})
const throttled = () =>
  Response.json({
    errors: [{ message: 'Throttled', extensions: { code: 'THROTTLED' } }],
    extensions: { cost: { requestedQueryCost: 4000, throttleStatus: { currentlyAvailable: 1000, restoreRate: 500 } } },
  })
const property = (i: number) => ({
  id: `prop${i}`,
  address: { street1: `${i} Main St`, street2: null, city: 'Springfield', province: 'ON', postalCode: 'A1A 1A1', country: 'Canada' },
})

function setup(...replies: Array<() => Response>) {
  const http = vi.fn<typeof fetch>(async (_url, init) => {
    // Schema lookups for the detail fields: this Jobber offers none, so the queries stay the basic ones.
    if (String(init?.body).includes('query TypeInfo')) return Response.json({ data: { __type: null } })
    const next = replies.shift()
    if (!next) throw new Error('unexpected request')
    return next()
  })
  const getAccessToken = vi.fn(async (o?: { force?: boolean }) => (o?.force ? 'a2' : 'a1'))
  const sleep = vi.fn<(ms: number) => Promise<void>>(async () => {})
  return { http, getAccessToken, sleep, c: createLiveJobberClient(getAccessToken, http, sleep) }
}

describe('live Jobber client', () => {
  it('sends the version header and bearer token', async () => {
    const { http, c } = setup(productsReply)
    const page = await c.listProducts(null)
    const [url, init] = http.mock.calls[0]
    const headers = init!.headers as Record<string, string>
    expect(url).toBe('https://api.getjobber.com/api/graphql')
    expect(headers['X-JOBBER-GRAPHQL-VERSION']).toBe('2025-04-16')
    expect(headers.Authorization).toBe('Bearer a1')
    expect(headers['Content-Type']).toBe('application/json')
    expect(JSON.parse(String(init!.body)).variables).toEqual({ after: null })
    expect(page).toEqual({
      nodes: [{ id: 'p1', name: 'Cat6', description: null, category: 'PRODUCT', internalUnitCost: 0.185, defaultUnitCost: 0.45 }],
      nextCursor: 'c1',
    })
  })

  it('waits and retries when throttled', async () => {
    const { http, sleep, c } = setup(throttled, productsReply)
    await c.listProducts(null)
    expect(http).toHaveBeenCalledTimes(2)
    expect(sleep).toHaveBeenCalledWith(6000)
  })

  it('gives up after three throttled replies', async () => {
    const { http, c } = setup(throttled, throttled, throttled)
    await expect(c.listProducts(null)).rejects.toThrow(/throttled/i)
    expect(http).toHaveBeenCalledTimes(3)
  })

  it('refreshes once and retries on 401', async () => {
    const { http, getAccessToken, c } = setup(() => new Response('', { status: 401 }), productsReply)
    await c.listProducts(null)
    expect(getAccessToken).toHaveBeenLastCalledWith({ force: true })
    expect(http).toHaveBeenCalledTimes(2)
    expect((http.mock.calls[1][1]!.headers as Record<string, string>).Authorization).toBe('Bearer a2')
  })

  it('fails without a token in the message when 401 persists after a refresh', async () => {
    const { c } = setup(() => new Response('', { status: 401 }), () => new Response('bad a2', { status: 401 }))
    const error = await c.listProducts(null).catch((e: Error) => e)
    expect((error as Error).message).toMatch(/401/)
    expect((error as Error).message).not.toMatch(/a1|a2/)
  })

  it('reports a GraphQL error', async () => {
    const { c } = setup(() => Response.json({ errors: [{ message: 'Field does not exist' }] }))
    await expect(c.listProducts(null)).rejects.toThrow('Field does not exist')
  })

  it("follows extra pages of a customer's properties", async () => {
    const { http, c } = setup(
      () =>
        reply({
          clients: {
            nodes: [
              {
                id: 'cl1', name: 'Alex', companyName: 'Acme', isArchived: false,
                emails: [{ address: 'a@x.example', primary: true }], phones: [{ number: '555', primary: true }],
                clientProperties: { nodes: Array.from({ length: 10 }, (_, i) => property(i)), pageInfo: { hasNextPage: true, endCursor: 'pc1' } },
              },
            ],
            pageInfo: { hasNextPage: false, endCursor: 'cc1' },
          },
        }),
      () =>
        reply({
          client: { clientProperties: { nodes: [property(10), property(11)], pageInfo: { hasNextPage: false, endCursor: 'pc2' } } },
        }),
    )
    const page = await c.listCustomers(null)
    expect(page.nodes[0].properties).toHaveLength(12)
    expect(page.nextCursor).toBeNull()
    expect(JSON.parse(String(http.mock.calls.filter(([, i]) => !String(i?.body).includes('query TypeInfo'))[1][1]!.body)).variables).toEqual({ id: 'cl1', after: 'pc1' })
  })

  it('maps a missing email, phone or address part to an empty string', async () => {
    const { c } = setup(() =>
      reply({
        clients: {
          nodes: [
            {
              id: 'cl1', name: 'Alex', companyName: null, isArchived: true, emails: [], phones: [],
              clientProperties: { nodes: [property(1)], pageInfo: { hasNextPage: false, endCursor: null } },
            },
          ],
          pageInfo: { hasNextPage: true, endCursor: 'cc1' },
        },
      }),
    )
    const page = await c.listCustomers(null)
    const node = page.nodes[0]
    expect(node.email).toBe('')
    expect(node.phone).toBe('')
    expect(node.companyName).toBe('')
    expect(node.isArchived).toBe(true)
    expect(node.properties[0]).toEqual({
      id: 'prop1', street1: '1 Main St', street2: '', city: 'Springfield', province: 'ON', postalCode: 'A1A 1A1', country: 'Canada',
    })
    expect(page.nextCursor).toBe('cc1')
  })

  it('picks the primary email and phone', async () => {
    const { c } = setup(() =>
      reply({
        clients: {
          nodes: [
            {
              id: 'cl1', name: 'Alex', companyName: '', isArchived: false,
              emails: [{ address: 'other@x.example', primary: false }, { address: 'main@x.example', primary: true }],
              phones: [{ number: '111', primary: false }],
              clientProperties: { nodes: [], pageInfo: { hasNextPage: false, endCursor: null } },
            },
          ],
          pageInfo: { hasNextPage: false, endCursor: null },
        },
      }),
    )
    const node = (await c.listCustomers(null)).nodes[0]
    expect(node.email).toBe('main@x.example')
    expect(node.phone).toBe('111')
  })

  it('reads the account', async () => {
    const { c } = setup(() => reply({ account: { id: 'acc1', name: 'Sample Co' } }))
    expect(await c.getAccount()).toEqual({ id: 'acc1', name: 'Sample Co' })
  })

  it('keeps the job page when one client\'s notes fail, and reports customer as skipped', async () => {
    const t = (name: string, fields: [string, string][]) => ({ __type: { name, kind: 'OBJECT', possibleTypes: null,
      fields: fields.map(([n, ty]) => ({ name: n, type: { name: ty, kind: ty === 'NoteConnection' ? 'OBJECT' : 'SCALAR', ofType: null } })) } })
    const types: Record<string, unknown> = {
      Job: t('Job', [['jobNumber', 'Int'], ['notes', 'NoteConnection']]), Client: t('Client', [['notes', 'NoteConnection']]),
      NoteConnection: { __type: { name: 'NoteConnection', kind: 'OBJECT', possibleTypes: null, fields: [{ name: 'nodes', type: { name: null, kind: 'LIST', ofType: { name: 'Note', kind: 'OBJECT', ofType: null } } }] } },
      Note: t('Note', [['message', 'String']]),
    }
    const http = vi.fn<typeof fetch>(async (_u, init) => {
      const body = JSON.parse(String(init?.body))
      if (body.query.includes('query TypeInfo')) return Response.json({ data: types[body.variables.name] ?? { __type: null } })
      if (body.query.includes('query ClientNotes')) return Response.json({ errors: [{ message: 'boom' }] })
      return reply({ jobs: { totalCount: 1, nodes: [{ id: 'j1', j_number: 5, j_client: { id: 'c1' } }], pageInfo: { hasNextPage: false, endCursor: null } } })
    })
    const c = createLiveJobberClient(async () => 'a1', http, async () => {})
    const page = await c.listJobs(null)
    expect(page.nodes).toHaveLength(1)
    expect(page.clientNotes).toEqual({})
    expect(page.skipped).toContain('customer')
  })

  it('exports DETAILS_PAGE_SIZE = 2 to stay under Jobber query cost limit', () => {
    expect(DETAILS_PAGE_SIZE).toBe(2)
  })

  it('falls back to job(id:) aliases when nodes(ids:) fails with a GraphQL validation error', async () => {
    const obj = (name: string, fields: [string, string, string?][]) => ({
      __type: {
        name, kind: 'OBJECT', possibleTypes: null,
        fields: fields.map(([n, ty, kind = 'SCALAR']) => ({ name: n, type: { name: ty, kind, ofType: null } })),
      },
    })
    const conn = (name: string, node: string) => ({
      __type: {
        name, kind: 'OBJECT', possibleTypes: null,
        fields: [{ name: 'nodes', type: { name: null, kind: 'LIST', ofType: { name: node, kind: 'OBJECT', ofType: null } } }],
      },
    })
    const types: Record<string, unknown> = {
      Query: obj('Query', [['nodes', 'Node', 'INTERFACE'], ['job', 'Job', 'OBJECT']]),
      Job: obj('Job', [['id', 'ID'], ['lineItems', 'LineConn', 'OBJECT']]),
      LineConn: conn('LineConn', 'Line'),
      Line: obj('Line', [['id', 'ID'], ['name', 'String'], ['quantity', 'Float']]),
    }
    const queries: string[] = []
    const http = vi.fn<typeof fetch>(async (_u, init) => {
      const body = JSON.parse(String(init?.body))
      if (body.query.includes('query TypeInfo')) return Response.json({ data: types[body.variables.name] ?? { __type: null } })
      queries.push(body.query)
      if (body.query.includes('nodes(ids:')) {
        return Response.json({ errors: [{ message: 'Type mismatch on variable $ids and argument ids', extensions: { code: 'GRAPHQL_VALIDATION_FAILED' } }] })
      }
      return reply({
        j0: { id: 'j1', d_items: { nodes: [{ id: 'li1', li_name: 'Cam', li_qty: 2 }] } },
        j1: null,
      })
    })
    const c = createLiveJobberClient(async () => 'a1', http, async () => {})
    const res = await c.listJobDetails(['j1', 'j2'])
    expect(queries).toHaveLength(2)
    expect(queries[0]).toContain('nodes(ids:')
    expect(queries[1]).toContain('j0: job(id: $id0)')
    expect(res.details.map((d) => d.jobId)).toEqual(['j1'])
    expect(res.details[0].lineItems[0].name).toBe('Cam')
    expect(res.missing).toEqual(['j2'])
    expect(res.skipped).toEqual(['visits', 'time sheets', 'expenses'])
  })

  it('drops entries with empty jobId and reports asked-for ids not returned in missing', async () => {
    const obj = (name: string, fields: [string, string, string?][]) => ({
      __type: {
        name, kind: 'OBJECT', possibleTypes: null,
        fields: fields.map(([n, ty, kind = 'SCALAR']) => ({ name: n, type: { name: ty, kind, ofType: null } })),
      },
    })
    const conn = (name: string, node: string) => ({
      __type: {
        name, kind: 'OBJECT', possibleTypes: null,
        fields: [{ name: 'nodes', type: { name: null, kind: 'LIST', ofType: { name: node, kind: 'OBJECT', ofType: null } } }],
      },
    })
    const types: Record<string, unknown> = {
      Query: obj('Query', [['nodes', 'Node', 'INTERFACE']]),
      Job: obj('Job', [['id', 'ID'], ['lineItems', 'LineConn', 'OBJECT']]),
      LineConn: conn('LineConn', 'Line'),
      Line: obj('Line', [['id', 'ID'], ['name', 'String'], ['quantity', 'Float']]),
    }
    const http = vi.fn<typeof fetch>(async (_u, init) => {
      const body = JSON.parse(String(init?.body))
      if (body.query.includes('query TypeInfo')) return Response.json({ data: types[body.variables.name] ?? { __type: null } })
      // First is a real Job, second is a non-Job node ({} -> empty jobId), third is null.
      return reply({
        nodes: [
          { id: 'j1', d_items: { nodes: [] } },
          {},
          null,
        ],
      })
    })
    const c = createLiveJobberClient(async () => 'a1', http, async () => {})
    const res = await c.listJobDetails(['j1', 'j2', 'j3'])
    expect(res.details.map((d) => d.jobId)).toEqual(['j1'])
    expect(res.missing).toEqual(['j2', 'j3'])
  })

  describe('a Jobber error on one job never blocks the page', () => {
    const obj = (name: string, fields: [string, string, string?][]) => ({
      __type: { name, kind: 'OBJECT', possibleTypes: null,
        fields: fields.map(([n, ty, kind = 'SCALAR']) => ({ name: n, type: { name: ty, kind, ofType: null } })) },
    })
    const types: Record<string, unknown> = {
      Query: obj('Query', [['nodes', 'Node', 'INTERFACE']]),
      Job: obj('Job', [['id', 'ID'], ['lineItems', 'LineConn', 'OBJECT']]),
      LineConn: { __type: { name: 'LineConn', kind: 'OBJECT', possibleTypes: null,
        fields: [{ name: 'nodes', type: { name: null, kind: 'LIST', ofType: { name: 'Line', kind: 'OBJECT', ofType: null } } }] } },
      Line: obj('Line', [['id', 'ID'], ['name', 'String'], ['quantity', 'Float']]),
    }
    const denied = { message: 'Record not found', extensions: { code: 'NOT_FOUND' } }
    const client = (answer: (ids: string[]) => Response) => {
      const asked: string[][] = []
      const http = vi.fn<typeof fetch>(async (_u, init) => {
        const body = JSON.parse(String(init?.body))
        if (body.query.includes('query TypeInfo')) return Response.json({ data: types[body.variables.name] ?? { __type: null } })
        asked.push(body.variables.ids)
        return answer(body.variables.ids)
      })
      return { c: createLiveJobberClient(async () => 'a1', http, async () => {}), asked }
    }

    it('keeps the jobs that came back when the error carries data', async () => {
      const { c, asked } = client(() => Response.json({ data: { nodes: [{ id: 'j1', d_items: { nodes: [] } }, null] }, errors: [denied] }))
      const res = await c.listJobDetails(['j1', 'j2'])
      expect(asked).toHaveLength(1)
      expect(res.details.map((d) => d.jobId)).toEqual(['j1'])
      expect(res.missing).toEqual(['j2'])
    })

    it('asks one job at a time when the error has no data, and reports the bad one missing', async () => {
      const { c, asked } = client((ids) => ids.includes('bad')
        ? Response.json({ data: null, errors: [denied] })
        : reply({ nodes: ids.map((id) => ({ id, d_items: { nodes: [] } })) }))
      const res = await c.listJobDetails(['j1', 'bad'])
      expect(asked).toEqual([['j1', 'bad'], ['j1'], ['bad']])
      expect(res.details.map((d) => d.jobId)).toEqual(['j1'])
      expect(res.missing).toEqual(['bad'])
    })

    it('still stops on an HTTP failure', async () => {
      const { c } = client(() => new Response('', { status: 500 }))
      await expect(c.listJobDetails(['j1', 'j2'])).rejects.toThrow('HTTP 500')
    })
  })

  it('sends each quote line its name and saveToProductsAndServices when Jobber wraps lineItems as [X!]!', async () => {
    // Jobber answers introspection only as deep as the query asks, so the reply is cut at the query's ofType depth.
    type T = { name: string | null; kind: string; ofType?: T | null }
    const wrap = (kinds: string[], name: string): T =>
      kinds.length ? { name: null, kind: kinds[0], ofType: wrap(kinds.slice(1), name) } : { name, kind: 'INPUT_OBJECT' }
    const cut = (t: T, depth: number): T => (depth === 0 ? { name: t.name, kind: t.kind } : { ...t, ofType: t.ofType ? cut(t.ofType, depth - 1) : null })
    const depthOf = (q: string) => (q.split('inputFields')[1] ?? q).split('ofType').length - 1
    let sent: Record<string, unknown> | null = null
    const http = vi.fn<typeof fetch>(async (_url, init) => {
      const body = JSON.parse(String(init?.body)) as { query: string; variables?: Record<string, unknown> }
      if (body.query.includes('QuoteCreateMeta')) {
        return reply({ __type: { fields: [{ name: 'quoteCreate', args: [{ name: 'attributes', type: wrap(['NON_NULL'], 'QuoteCreateAttributes') }] }] } })
      }
      if (body.query.includes('InputMeta')) {
        const d = depthOf(body.query)
        return reply({ __type: { inputFields: [
          { name: 'clientId', type: cut(wrap(['NON_NULL'], 'EncodedId'), d) },
          { name: 'title', type: cut({ name: 'String', kind: 'SCALAR' }, d) },
          { name: 'lineItems', type: cut(wrap(['NON_NULL', 'LIST', 'NON_NULL'], 'QuoteCreateLineItemAttributes'), d) },
        ] } })
      }
      if (body.query.includes('LineMeta')) {
        const names = body.variables?.name === 'QuoteCreateLineItemAttributes'
          ? ['name', 'description', 'quantity', 'unitPrice', 'saveToProductsAndServices', 'taxable'] : ['clientId', 'title', 'lineItems']
        return reply({ __type: { inputFields: names.map((name) => ({ name })) } })
      }
      sent = body.variables?.payload as Record<string, unknown>
      return reply({ quoteCreate: { quote: { id: 'q1', quoteNumber: '7', title: 'T', jobberWebUri: '' }, userErrors: [] } })
    })
    const c = createLiveJobberClient(vi.fn(async () => 'a1'), http, vi.fn(async () => {}))
    await c.createDraftQuote({ clientId: 'c1', propertyId: null, title: 'T', lineItems: [
      { name: 'Dome camera', description: '', quantity: 2, unitPrice: 300, taxable: true, saveToProductsAndServices: false },
    ] })
    expect(sent!.lineItems).toEqual([{ name: 'Dome camera', description: '', quantity: 2, unitPrice: 300, taxable: true, saveToProductsAndServices: false }])
  })

  describe('the quote Introduction', () => {
    type F = { name: string; type: { name: string | null; kind: string; ofType?: unknown } }
    const scalar = (name: string): F => ({ name, type: { name: 'String', kind: 'SCALAR' } })
    async function push(topExtra: F[], introType?: { name: string; fields: string[] }) {
      let sent: Record<string, unknown> | null = null
      const http = vi.fn<typeof fetch>(async (_url, init) => {
        const body = JSON.parse(String(init?.body)) as { query: string; variables?: Record<string, unknown> }
        if (body.query.includes('QuoteCreateMeta')) return reply({ __type: { fields: [{ name: 'quoteCreate', args: [{ name: 'attributes', type: { name: 'QuoteCreateAttributes', kind: 'INPUT_OBJECT' } }] }] } })
        if (body.query.includes('InputMeta')) return reply({ __type: { inputFields: [scalar('title'), scalar('message'), { name: 'clientId', type: { name: 'EncodedId', kind: 'SCALAR' } }, ...topExtra] } })
        if (body.query.includes('IntroMeta')) return reply({ __type: introType && body.variables?.name === introType.name ? { inputFields: introType.fields.map((name) => ({ name })) } : null })
        if (body.query.includes('LineMeta')) return reply({ __type: null })
        sent = body.variables?.payload as Record<string, unknown>
        return reply({ quoteCreate: { quote: { id: 'q1', quoteNumber: '7', title: 'T', jobberWebUri: '' }, userErrors: [] } })
      })
      const c = createLiveJobberClient(vi.fn(async () => 'a1'), http, vi.fn(async () => {}))
      await c.createDraftQuote({ clientId: 'c1', title: 'Camera swap', message: 'Terms:\nNet 30', introduction: { title: 'Camera swap', body: 'Replace the camera.' }, lineItems: [] })
      return sent!
    }
    it('fills an introduction input object with its title and body, and keeps the scope out of the message', async () => {
      const sent = await push([{ name: 'introduction', type: { name: 'QuoteIntroductionAttributes', kind: 'INPUT_OBJECT' } }], { name: 'QuoteIntroductionAttributes', fields: ['title', 'body'] })
      expect(sent.introduction).toEqual({ title: 'Camera swap', body: 'Replace the camera.' })
      expect(sent.message).toBe('Terms:\nNet 30')
    })
    it('fills separate introduction title and body text fields', async () => {
      const sent = await push([scalar('introductionTitle'), scalar('introductionBody')])
      expect([sent.introductionTitle, sent.introductionBody, sent.message]).toEqual(['Camera swap', 'Replace the camera.', 'Terms:\nNet 30'])
    })
    it('puts the scope at the top of the message when Jobber has no introduction field', async () => {
      const sent = await push([])
      expect(sent.message).toBe('Scope of Work:\nReplace the camera.\n\nTerms:\nNet 30')
    })
  })
})

describe('updateDraftQuote (Dec 16)', () => {
  type T = { name: string | null; kind: string; ofType?: T | null }
  const named = (name: string): T => ({ name: null, kind: 'NON_NULL', ofType: { name, kind: 'INPUT_OBJECT' } })
  const list = (name: string): T => ({ name: null, kind: 'NON_NULL', ofType: { name: null, kind: 'LIST', ofType: { name: null, kind: 'NON_NULL', ofType: { name, kind: 'INPUT_OBJECT' } } } })
  const id: T = { name: null, kind: 'NON_NULL', ofType: { name: 'EncodedId', kind: 'SCALAR' } }
  const MUTATIONS = [
    { name: 'quoteEdit', args: [{ name: 'quoteId', type: id }, { name: 'attributes', type: named('QuoteEditAttributes') }] },
    { name: 'quoteCreateLineItems', args: [{ name: 'quoteId', type: id }, { name: 'lineItems', type: list('QuoteCreateLineItemAttributes') }] },
    { name: 'quoteDeleteLineItems', args: [{ name: 'quoteId', type: id }, { name: 'lineItemIds', type: { name: null, kind: 'NON_NULL', ofType: { name: null, kind: 'LIST', ofType: id } } }] },
  ]
  function jobber(status: string, mutations = MUTATIONS) {
    const sent: { op: string; vars: Record<string, unknown> }[] = []
    const http = vi.fn<typeof fetch>(async (_url, init) => {
      const body = JSON.parse(String(init?.body)) as { query: string; variables: Record<string, unknown> }
      const op = body.query.match(/(query|mutation) (\w+)/)?.[2] ?? ''
      if (op === 'MutationMeta') return reply({ __type: { fields: mutations } })
      if (op === 'InputMeta') return reply({ __type: { inputFields: ['title', 'message', 'customFields'].map((name) => ({ name, type: { name: 'String', kind: 'SCALAR' } })) } })
      if (op === 'LineMeta') return reply({ __type: { inputFields: ['name', 'description', 'quantity', 'unitPrice', 'taxable', 'saveToProductsAndServices'].map((name) => ({ name })) } })
      if (op === 'QuoteState') return reply({ quote: { id: 'q918', quoteNumber: '918', quoteStatus: status, title: 'Old', jobberWebUri: 'https://j/918', lineItems: { nodes: [{ id: 'L1' }, { id: 'L2' }] } } })
      sent.push({ op, vars: body.variables })
      if (op === 'QuoteCreateLines') return reply({ quoteCreateLineItems: { userErrors: [] } })
      if (op === 'QuoteDeleteLines') return reply({ quoteDeleteLineItems: { userErrors: [] } })
      return reply({ quoteEdit: { quote: { id: 'q918', quoteNumber: '918', title: 'Gate', jobberWebUri: 'https://j/918' }, userErrors: [] } })
    })
    return { sent, c: createLiveJobberClient(vi.fn(async () => 'a1'), http, vi.fn(async () => {})) }
  }
  const input = { clientId: 'c1', title: 'Gate', message: 'Terms', lineItems: [{ name: 'Dome', description: '', quantity: 2, unitPrice: 300, taxable: true }] }

  it('adds the new lines, then removes the old ones, then sets the title and message, on a draft', async () => {
    const { c, sent } = jobber('draft')
    expect(await c.updateDraftQuote('q918', input)).toEqual({ id: 'q918', quoteNumber: '918', webUri: 'https://j/918', title: 'Gate' })
    expect(sent.map((s) => s.op)).toEqual(['QuoteCreateLines', 'QuoteDeleteLines', 'QuoteEdit'])
    expect(sent[0].vars).toEqual({ quoteId: 'q918', lines: [{ name: 'Dome', description: '', quantity: 2, unitPrice: 300, taxable: true, saveToProductsAndServices: false }] })
    expect(sent[1].vars).toEqual({ quoteId: 'q918', ids: ['L1', 'L2'] })
    expect(sent[2].vars).toEqual({ quoteId: 'q918', payload: { title: 'Gate', message: 'Terms' } })
  })
  it('changes nothing and returns null once the quote was sent', async () => {
    const { c, sent } = jobber('awaiting_response')
    expect(await c.updateDraftQuote('q918', input)).toBeNull()
    expect(sent).toEqual([])
  })
  it('says so, changing nothing, when Jobber will not tell a quote\'s status', async () => {
    const http = vi.fn<typeof fetch>(async (_url, init) => {
      const body = JSON.parse(String(init?.body)) as { query: string }
      if (body.query.includes('MutationMeta')) return reply({ __type: { fields: MUTATIONS } })
      return Response.json({ errors: [{ message: "Field 'quoteStatus' doesn't exist on type 'Quote'" }] })
    })
    const c = createLiveJobberClient(vi.fn(async () => 'a1'), http, vi.fn(async () => {}))
    await expect(c.updateDraftQuote('q918', input)).rejects.toThrow(JobberQuoteUpdateUnsupported)
    expect(http).toHaveBeenCalledTimes(2)
  })
  it('says so, changing nothing, when Jobber has no way to edit quote lines', async () => {
    const { c, sent } = jobber('draft', MUTATIONS.filter((m) => m.name !== 'quoteCreateLineItems'))
    await expect(c.updateDraftQuote('q918', input)).rejects.toThrow(JobberQuoteUpdateUnsupported)
    expect(sent).toEqual([])
  })
})
