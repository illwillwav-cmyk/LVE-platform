import { JobberQuoteUpdateUnsupported, type JobberClient, type JobberCustomer, type JobberJob, type JobberJobDetails, type JobberNote, type JobberProduct, type JobberProperty, type JobberQuoteInput, type JobberQuoteLineInput, type JobberQuoteResult, type Page } from './client'
import { clientDetailSelection, historySelection, jobDetailsQuery, jobDetailsSelection, parseJobDetails, jobsSelection, parseClientDetails, parseHistory, parseJobs, parseNotes, parsePropertyDetails, propertyDetailSelection,
  toTypeInfo, TYPE_QUERY, type TypeInfo } from './details'

// The only file that knows Jobber's GraphQL field names. Everything marked UNVERIFIED is settled in Task 18.

// UNVERIFIED until Task 18: whether this is still the newest API version.
export const JOBBER_API_VERSION = '2025-04-16'
// URLs below are from the archived official docs; re-checked against the live app in Task 18.
const GRAPHQL_URL = 'https://api.getjobber.com/api/graphql'
export const JOBBER_TOKEN_URL = 'https://api.getjobber.com/api/oauth/token'
// Scopes are set on the Jobber app, not in this URL.
export function jobberAuthorizeUrl(clientId: string, redirectUri: string, state: string) {
  const params = new URLSearchParams({ response_type: 'code', client_id: clientId, redirect_uri: redirectUri, state })
  return `https://api.getjobber.com/api/oauth/authorize?${params}`
}
const MAX_THROTTLED = 3
// Jobber charges ~10,000 points per query at most. A job with notes(first: 20) and visits(first: 10) { notes(first: 10) }
// costs ~700-1,000 points, so 25 jobs a page (6,700-10,000+) can exceed the bucket and never succeed; 10 stays well under.
const JOBS_PAGE_SIZE = 10
// Per-job details node arithmetic (worst case):
//   1 job + 30 lineItems + 10 visits * (1 + 3 assignedUsers) + 30 timeSheetEntries * (1 + user + visit) + 10 expenses * (1 + enteredBy)
//   = 1 + 30 + 40 + 90 + 20 = 181 object nodes per job (~905-1,448 pts at ~5-8 pts/node, well under 10,000 / 2 = 5,000 pts/job).
// At 2 jobs a page, worst-case cost is ~1,810-2,896 pts (well under Jobber's 10,000-point hard ceiling).
export const DETAILS_PAGE_SIZE = 2

type GqlErrorItem = { message: string; extensions?: { code?: string; problems?: unknown } }
class JobberGraphqlError extends Error {
  // data: what Jobber still answered alongside the errors (a failed node comes back null), if anything.
  constructor(readonly errors: GqlErrorItem[], readonly data: unknown = null) {
    super(`Jobber API error: ${errors.map((e) => e.message).join('; ')}`)
  }
}
const VALIDATION_CODE = /validation|undefined|mismatch|invalid|argument|type/i
const VALIDATION_MSG = /validation|doesn't exist|does not exist|cannot query|mismatch|invalid|unknown|argument|variable|fragment|not defined|expected|nodes/i
function isGraphqlValidationError(err: unknown): boolean {
  if (!(err instanceof JobberGraphqlError)) return false
  return err.errors.some((e) =>
    Boolean(e.extensions?.problems)
    || VALIDATION_CODE.test(e.extensions?.code ?? '')
    || VALIDATION_MSG.test(e.message),
  )
}

// UNVERIFIED until Task 18: the account query.
const ACCOUNT_QUERY = `query Account { account { id name } }`

// UNVERIFIED until Task 18: the root query name and arguments for products (productOrServices is a guess),
// and the category enum values (passed through raw, e.g. PRODUCT / SERVICE).
const PRODUCTS_QUERY = `query Products($after: String) {
  productOrServices(first: 50, after: $after) {
    nodes { id name description category internalUnitCost defaultUnitCost }
    pageInfo { hasNextPage endCursor }
  }
}`

// UNVERIFIED until Task 18: the PropertyAddress sub-field names.
const propertyFields = (detail = '') => `nodes { id address { street1 street2 city province postalCode country } ${detail} }
    pageInfo { hasNextPage endCursor }`

// UNVERIFIED until Task 18: client field names (emails/phones lists with a primary flag, clientProperties).
// 25 clients x 10 nested properties keeps the query cost under the 10,000-point bucket.
// The detail selections (lib/jobber/details.ts) are empty strings when Jobber's schema offers none of the fields.
const clientsQuery = (clientDetail = '', propertyDetail = '') => `query Clients($after: String) {
  clients(first: 25, after: $after) {
    nodes {
      id name companyName isArchived
      emails { address primary }
      phones { number primary }
      clientProperties(first: 10) { ${propertyFields(propertyDetail)} }
      ${clientDetail}
    }
    pageInfo { hasNextPage endCursor }
  }
}`

// UNVERIFIED until Task 18: the single-client query and the id argument type.
const clientPropertiesQuery = (propertyDetail = '') => `query ClientProperties($id: EncodedId!, $after: String) {
  client(id: $id) { clientProperties(first: 10, after: $after) { ${propertyFields(propertyDetail)} } }
}`

type Connection<T> = { nodes: T[]; pageInfo: { hasNextPage: boolean; endCursor: string | null } }
type RawProperty = {
  id: string
  address: Partial<Record<'street1' | 'street2' | 'city' | 'province' | 'postalCode' | 'country', string | null>> | null
}
type RawClient = {
  id: string
  name: string | null
  companyName: string | null
  isArchived: boolean
  emails: { address: string; primary: boolean }[] | null
  phones: { number: string; primary: boolean }[] | null
  clientProperties: Connection<RawProperty>
}

const nextCursor = (c: Connection<unknown>) => (c.pageInfo.hasNextPage ? c.pageInfo.endCursor : null)
const primary = <T extends { primary: boolean }>(list: T[] | null) => list?.find((x) => x.primary) ?? list?.[0]

function toProperty(p: RawProperty): JobberProperty {
  const a = p.address ?? {}
  return {
    details: parsePropertyDetails(p as unknown as Record<string, unknown>),
    id: p.id,
    street1: a.street1 ?? '',
    street2: a.street2 ?? '',
    city: a.city ?? '',
    province: a.province ?? '',
    postalCode: a.postalCode ?? '',
    country: a.country ?? '',
  }
}

export function createLiveJobberClient(
  getAccessToken: (o?: { force?: boolean }) => Promise<string>,
  http: typeof fetch = fetch,
  sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
): JobberClient {
  // Error messages name only HTTP statuses and GraphQL error text, never the token.
  async function gql<T>(query: string, variables: Record<string, unknown> = {}): Promise<T> {
    let refreshed = false
    let throttled = 0
    for (;;) {
      const token = await getAccessToken(refreshed ? { force: true } : undefined)
      const res = await http(GRAPHQL_URL, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'X-JOBBER-GRAPHQL-VERSION': JOBBER_API_VERSION,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ query, variables }),
      })
      if (res.status === 401 && !refreshed) {
        refreshed = true
        continue
      }
      if (!res.ok) throw new Error(`Jobber API request failed (HTTP ${res.status})`)
      const json = await res.json()
      const errors: GqlErrorItem[] = json.errors ?? []
      if (errors.some((e) => e.extensions?.code === 'THROTTLED')) {
        if (++throttled >= MAX_THROTTLED) throw new Error('Jobber API is throttled; try again in a minute')
        const c = json.extensions?.cost
        const deficit = (c?.requestedQueryCost ?? 0) - (c?.throttleStatus?.currentlyAvailable ?? 0)
        const rate = c?.throttleStatus?.restoreRate || 1
        await sleep(Math.max(1, Math.ceil(deficit / rate)) * 1000)
        continue
      }
      if (errors.length) throw new JobberGraphqlError(errors, json.data ?? null)
      return json.data as T
    }
  }

  // Jobber's schema, read once per client object (one sync) and only for the types the selections need.
  const types = new Map<string, Promise<TypeInfo | null>>()
  const lookup = (name: string) => {
    if (!name) return Promise.resolve(null)
    if (!types.has(name)) types.set(name, gql<{ __type: Parameters<typeof toTypeInfo>[0] }>(TYPE_QUERY, { name }).then((d) => toTypeInfo(d.__type)))
    return types.get(name)!
  }
  let detail: Promise<{ client: string; property: string }> | null = null
  const details = () => (detail ??= Promise.all([clientDetailSelection(lookup), propertyDetailSelection(lookup)])
    .then(([client, property]) => ({ client, property })))
  // Set when Jobber refused the detail fields; the sync then keeps the basic fields and records why.
  let detailsFailed: string | null = null

  async function toCustomer(c: RawClient, propertyDetail: string): Promise<JobberCustomer> {
    const properties = c.clientProperties.nodes.map(toProperty)
    let after = nextCursor(c.clientProperties)
    while (after) {
      const data = await gql<{ client: { clientProperties: Connection<RawProperty> } }>(clientPropertiesQuery(propertyDetail), { id: c.id, after })
      properties.push(...data.client.clientProperties.nodes.map(toProperty))
      after = nextCursor(data.client.clientProperties)
    }
    return {
      id: c.id,
      name: c.name ?? '',
      companyName: c.companyName ?? '',
      email: primary(c.emails)?.address ?? '',
      phone: primary(c.phones)?.number ?? '',
      isArchived: c.isArchived,
      properties,
      details: parseClientDetails(c as unknown as Record<string, unknown>),
    }
  }


  type IntrospectType = { name: string | null; kind: string; ofType?: IntrospectType | null }
  // Null when the reply was cut short: never guess another type's name (that sent every line empty).
  const unwrap = (t: IntrospectType | null | undefined): string | null => (!t ? null : t.name ?? unwrap(t.ofType))
  // Deep enough for [X!]! (NON_NULL → LIST → NON_NULL → X) with room to spare.
  const TYPE = 'type { name kind ofType { name kind ofType { name kind ofType { name kind ofType { name kind } } } } }'

  function lineRow(lineFields: Set<string>, li: JobberQuoteLineInput): Record<string, unknown> {
    const row: Record<string, unknown> = {}
    if (lineFields.has('name')) row.name = li.name
    if (lineFields.has('description')) row.description = li.description
    if (lineFields.has('quantity')) row.quantity = li.quantity
    if (lineFields.has('unitPrice')) row.unitPrice = li.unitPrice
    if (lineFields.has('saveToProductsAndServices')) row.saveToProductsAndServices = li.saveToProductsAndServices ?? false
    if (lineFields.has('taxable') && li.taxable !== undefined) row.taxable = li.taxable
    if (lineFields.has('textOnly') && li.textOnly) row.textOnly = true
    return row
  }

  // The fields a line item input type takes; only a type that really is a line item (it takes a name) is trusted.
  async function lineFieldsOf(typeName: string | null): Promise<Set<string>> {
    let lineFields = new Set(['name', 'description', 'quantity', 'unitPrice', 'saveToProductsAndServices', 'taxable'])
    if (typeName) {
      const lineMeta = await gql<{ __type: { inputFields: { name: string }[] } | null }>(
        `query LineMeta($name: String!) { __type(name: $name) { inputFields { name } } }`, { name: typeName })
      const found = new Set((lineMeta.__type?.inputFields ?? []).map((f) => f.name))
      if (found.has('name')) lineFields = found
    }
    return lineFields
  }

  // A quote's title, Introduction and message, for a create or edit input type with these fields.
  async function quoteText(fields: { name: string; type: IntrospectType }[], input: JobberQuoteInput): Promise<Record<string, unknown>> {
    const topFields = new Set(fields.map((f) => f.name))
    const payload: Record<string, unknown> = {}
    if (topFields.has('title')) payload.title = input.title
      // Jobber's API names for the quote Introduction aren't documented, so find them: any input field named like
    // "intro…". A text field named like a title takes the title, any other the body; an input object is filled by
    // its own title-like and body-like fields.
    let introPlaced = false
    const intro = input.introduction
    if (intro?.body.trim()) {
      const leaf = (t: IntrospectType | null | undefined): IntrospectType | null => (!t ? null : t.name ? t : leaf(t.ofType))
      for (const f of fields.filter((x) => /intro/i.test(x.name))) {
        const t = leaf(f.type)
        if (t?.kind === 'INPUT_OBJECT' && t.name) {
          const sub = await gql<{ __type: { inputFields: { name: string }[] } | null }>(
            `query IntroMeta($name: String!) { __type(name: $name) { inputFields { name } } }`, { name: t.name })
          const names = (sub.__type?.inputFields ?? []).map((x) => x.name)
          const tf = names.find((n) => /title|heading/i.test(n))
          const bf = names.find((n) => n !== tf && /body|text|content|description|message/i.test(n))
          const obj: Record<string, string> = {}
          if (tf) obj[tf] = intro.title
          if (bf) { obj[bf] = intro.body; introPlaced = true }
          if (Object.keys(obj).length) payload[f.name] = obj
        } else if (/title|heading/i.test(f.name)) {
          payload[f.name] = intro.title
        } else {
          payload[f.name] = intro.body
          introPlaced = true
        }
      }
    }
    const message = [!introPlaced && intro?.body.trim() ? `Scope of Work:\n${intro.body.trim()}` : '', input.message ?? '']
      .filter(Boolean).join('\n\n')
    if (message && topFields.has('message')) payload.message = message
    return payload
  }

  return {
    async getAccount() {
      const { account } = await gql<{ account: { id: string; name: string } }>(ACCOUNT_QUERY)
      return { id: account.id, name: account.name }
    },
    async listProducts(after): Promise<Page<JobberProduct>> {
      const { productOrServices: c } = await gql<{ productOrServices: Connection<JobberProduct> }>(PRODUCTS_QUERY, { after })
      return {
        nodes: c.nodes.map((p) => ({
          id: p.id,
          name: p.name,
          description: p.description,
          category: p.category,
          internalUnitCost: p.internalUnitCost,
          defaultUnitCost: p.defaultUnitCost,
        })),
        nextCursor: nextCursor(c),
      }
    },
    async listCustomers(after): Promise<Page<JobberCustomer>> {
      let sel = { client: '', property: '' }
      if (!detailsFailed) {
        try { sel = await details() } catch (e) { detailsFailed = e instanceof Error ? e.message : 'schema lookup failed' }
      }
      let clients: Connection<RawClient>
      try {
        ;({ clients } = await gql<{ clients: Connection<RawClient> }>(clientsQuery(sel.client, sel.property), { after }))
      } catch (e) {
        // Only the detail fields are new; without them the query is the one that has always worked.
        if (!sel.client && !sel.property) throw e
        detailsFailed = e instanceof Error ? e.message : 'unknown error'
        sel = { client: '', property: '' }
        ;({ clients } = await gql<{ clients: Connection<RawClient> }>(clientsQuery(), { after }))
      }
      const nodes: JobberCustomer[] = []
      for (const c of clients.nodes) nodes.push(await toCustomer(c, sel.property)) // sequential: keeps within the rate limit
      return { nodes, nextCursor: nextCursor(clients) }
    },
    get detailsWarning() { return detailsFailed ?? undefined },
    async listHistory(clientId: string) {
      const sel = await historySelection(lookup)
      if (!sel) return []
      const data = await gql<{ client: Record<string, unknown> | null }>(`query History($id: EncodedId!) { client(id: $id) { ${sel} } }`, { id: clientId })
      return parseHistory(data.client)
    },
    async listJobs(after) {
      const { sel, skipped, clientSel } = await jobsSelection(lookup)
      const { jobs } = await gql<{ jobs: Connection<Record<string, unknown>> & { totalCount: number } }>(
        `query Jobs($after: String) { jobs(first: ${JOBS_PAGE_SIZE}, after: $after) { totalCount nodes { ${sel} } pageInfo { hasNextPage endCursor } } }`, { after })
      const nodes: JobberJob[] = jobs.nodes.map(parseJobs)
      const clientNotes: Record<string, JobberNote[]> = {}
      // One call per distinct client, sequential: keeps within the rate limit.
      if (clientSel) for (const id of new Set(nodes.map((j) => j.clientId).filter(Boolean))) {
        // Best effort: a client whose notes can't be read is left out and reported, the page still imports.
        try {
          const d = await gql<{ client: { c_notes?: unknown } | null }>(`query ClientNotes($id: EncodedId!) { client(id: $id) { ${clientSel} } }`, { id })
          clientNotes[id] = parseNotes(d.client?.c_notes, 'customer')
        } catch { if (!skipped.includes('customer')) skipped.push('customer') }
      }
      return { nodes, nextCursor: nextCursor(jobs), total: jobs.totalCount ?? 0, clientNotes, skipped }
    },
    // Up to DETAILS_PAGE_SIZE (2) jobs a page; falls back once to job(id:) aliases if nodes(ids:) fails GraphQL validation.
    async listJobDetails(jobIds) {
      const { sel, skipped } = await jobDetailsSelection(lookup)
      if (!jobIds.length) return { details: [], skipped, missing: [] }
      if (!sel) return { details: [], skipped, missing: [...jobIds] }
      type R = Record<string, unknown> | null
      let useNodes = !!(await lookup('Query'))?.fields.some((f) => f.name === 'nodes')
      // A Jobber error that still came with data (one deleted or hidden job among the page) keeps the jobs that did come back.
      const fetch = async (ids: string[]): Promise<R[]> => {
        const { query, variables } = jobDetailsQuery(ids, sel, useNodes)
        let data: Record<string, unknown> | null
        try { data = await gql<Record<string, unknown>>(query, variables) } catch (err) {
          if (!(err instanceof JobberGraphqlError) || !err.data || isGraphqlValidationError(err)) throw err
          data = err.data as Record<string, unknown>
        }
        return (useNodes ? (data?.nodes as R[] | undefined) : Object.values(data ?? {}) as R[]) ?? []
      }
      // Last resort for a GraphQL error with no data: one job at a time, so one bad job is reported missing and never blocks the
      // page (which would stall the import on it for good). HTTP and throttle errors are not GraphQL errors and still stop the page.
      const oneByOne = async (err: unknown): Promise<R[]> => {
        if (!(err instanceof JobberGraphqlError) || jobIds.length < 2) {
          if (err instanceof JobberGraphqlError && !isGraphqlValidationError(err)) return []
          throw err
        }
        const out: R[] = []
        for (const id of jobIds) {
          try { out.push(...await fetch([id])) } catch (e) { if (!(e instanceof JobberGraphqlError)) throw e }
        }
        return out
      }
      let raws: R[]
      try { raws = await fetch(jobIds) } catch (err) {
        if (useNodes && isGraphqlValidationError(err)) {
          useNodes = false
          try { raws = await fetch(jobIds) } catch (e) { raws = await oneByOne(e) }
        } else raws = await oneByOne(err)
      }
      const details: JobberJobDetails[] = raws
        .filter((r): r is Record<string, unknown> => !!r)
        .map(parseJobDetails)
        .filter((d) => d.jobId !== '')
      const found = new Set(details.map((d) => d.jobId))
      const missing = jobIds.filter((id) => !found.has(id))
      return { details, skipped, missing }
    },
    async createDraftQuote(input: JobberQuoteInput): Promise<JobberQuoteResult> {
      // Introspect quoteCreate's exact argument & input type so schema version differences never break push.
      const meta = await gql<{
        __type: {
          fields: {
            name: string
            args: { name: string; type: IntrospectType }[]
          }[]
        } | null
      }>(`query QuoteCreateMeta {
        __type(name: "Mutation") {
          fields {
            name
            args { name ${TYPE} }
          }
        }
      }`)
      const field = meta.__type?.fields.find((f) => f.name === 'quoteCreate')
      const arg = field?.args[0]
      const argName = arg?.name ?? 'attributes'
      const inputTypeName = unwrap(arg?.type) ?? 'QuoteCreateAttributes'

      // Check which fields exist on the input type & its lineItems input type so we only send valid fields.
      const inputMeta = await gql<{
        __type: { inputFields: { name: string; type: IntrospectType }[] } | null
      }>(`query InputMeta($name: String!) {
        __type(name: $name) {
          inputFields { name ${TYPE} }
        }
      }`, { name: inputTypeName })
      const topFields = new Set((inputMeta.__type?.inputFields ?? []).map((f) => f.name))
      const lineItemsField = inputMeta.__type?.inputFields.find((f) => f.name === 'lineItems')
      const lineItemTypeName = lineItemsField ? unwrap(lineItemsField.type) : null

      const lineFields = await lineFieldsOf(lineItemTypeName)

      const payload: Record<string, unknown> = {}
      if (topFields.has('clientId')) payload.clientId = input.clientId
      if (input.propertyId && topFields.has('propertyId')) payload.propertyId = input.propertyId
      Object.assign(payload, await quoteText(inputMeta.__type?.inputFields ?? [], input))
      if (topFields.has('lineItems')) {
        payload.lineItems = input.lineItems.map((li) => lineRow(lineFields, li))
      }

      const mutation = `mutation CreateDraftQuote($payload: ${inputTypeName}!) {
        quoteCreate(${argName}: $payload) {
          quote { id quoteNumber title jobberWebUri }
          userErrors { message }
        }
      }`
      const res = await gql<{
        quoteCreate: {
          quote: { id: string; quoteNumber: string | null; title: string | null; jobberWebUri: string | null } | null
          userErrors: { message: string }[]
        }
      }>(mutation, { payload })

      const errs = res.quoteCreate.userErrors ?? []
      if (errs.length > 0) throw new Error(`Jobber rejected quote: ${errs.map((e) => e.message).join('; ')}`)
      const q = res.quoteCreate.quote
      if (!q) throw new Error('Jobber did not return a created quote')
      return {
        id: q.id,
        quoteNumber: q.quoteNumber ?? '',
        webUri: q.jobberWebUri ?? '',
        title: q.title ?? input.title,
      }
    },
    // Dec 16: rewrite the quote an estimate already pushed. New lines go in before the old ones come out, so a
    // failure part way never leaves the quote empty; the title and message follow.
    async updateDraftQuote(quoteId: string, input: JobberQuoteInput): Promise<JobberQuoteResult | null> {
      type Arg = { name: string; type: IntrospectType }
      const meta = await gql<{ __type: { fields: { name: string; args: Arg[] }[] } | null }>(`query MutationMeta {
        __type(name: "Mutation") { fields { name args { name ${TYPE} } } }
      }`)
      const field = (name: string) => meta.__type?.fields.find((f) => f.name === name)
      const edit = field('quoteEdit'), add = field('quoteCreateLineItems'), remove = field('quoteDeleteLineItems')
      if (!edit || !add || !remove) throw new JobberQuoteUpdateUnsupported('Jobber cannot edit quote lines from LVE')
      const idArg = (f: { args: Arg[] }) => f.args.find((a) => /^(quote)?id$/i.test(a.name))?.name ?? 'quoteId'
      const otherArg = (f: { args: Arg[] }) => f.args.find((a) => !/^(quote)?id$/i.test(a.name))
      const editInput = otherArg(edit), addInput = otherArg(add), removeIds = otherArg(remove)
      if (!editInput || !addInput || !removeIds) throw new JobberQuoteUpdateUnsupported('Jobber quote edit takes unknown arguments')
      const editType = unwrap(editInput.type) ?? 'QuoteEditAttributes'
      const lineType = unwrap(addInput.type) ?? 'QuoteCreateLineItemAttributes'
      const idType = unwrap(removeIds.type) ?? 'EncodedId'

      type State = { quote: { id: string; quoteNumber: string | null; quoteStatus: string | null; lineItems: { nodes: { id: string }[] } } | null }
      let state: State
      try {
        state = await gql<State>(
          `query QuoteState($id: EncodedId!) { quote(id: $id) { id quoteNumber quoteStatus lineItems { nodes { id } } } }`, { id: quoteId })
      } catch (e) {
        // Jobber's schema names the status otherwise: nothing written yet, so a fresh draft is safe.
        if (e instanceof JobberGraphqlError) throw new JobberQuoteUpdateUnsupported(e.message)
        throw e
      }
      if (!state.quote) return null   // gone from Jobber: a fresh draft takes its place
      if (String(state.quote.quoteStatus ?? '').toLowerCase() !== 'draft') return null

      const fail = (what: string, r: { userErrors?: { message: string }[] } | undefined) => {
        const errs = r?.userErrors ?? []
        if (errs.length) throw new Error(`Jobber rejected the ${what}: ${errs.map((e) => e.message).join('; ')}`)
      }
      const lineFields = await lineFieldsOf(lineType)
      if (input.lineItems.length) {
        const r = await gql<{ quoteCreateLineItems: { userErrors: { message: string }[] } }>(
          `mutation QuoteCreateLines($quoteId: EncodedId!, $lines: [${lineType}!]!) {
            quoteCreateLineItems(${idArg(add)}: $quoteId, ${addInput.name}: $lines) { userErrors { message } }
          }`, { quoteId, lines: input.lineItems.map((li) => lineRow(lineFields, li)) })
        fail('new lines', r.quoteCreateLineItems)
      }
      const old = state.quote.lineItems.nodes.map((n) => n.id)
      if (old.length) {
        const r = await gql<{ quoteDeleteLineItems: { userErrors: { message: string }[] } }>(
          `mutation QuoteDeleteLines($quoteId: EncodedId!, $ids: [${idType}!]!) {
            quoteDeleteLineItems(${idArg(remove)}: $quoteId, ${removeIds.name}: $ids) { userErrors { message } }
          }`, { quoteId, ids: old })
        fail('removal of the old lines', r.quoteDeleteLineItems)
      }
      const inputMeta = await gql<{ __type: { inputFields: { name: string; type: IntrospectType }[] } | null }>(
        `query InputMeta($name: String!) { __type(name: $name) { inputFields { name ${TYPE} } } }`, { name: editType })
      const r = await gql<{ quoteEdit: { quote: { id: string; quoteNumber: string | null; title: string | null; jobberWebUri: string | null } | null; userErrors: { message: string }[] } }>(
        `mutation QuoteEdit($quoteId: EncodedId!, $payload: ${editType}!) {
          quoteEdit(${idArg(edit)}: $quoteId, ${editInput.name}: $payload) { quote { id quoteNumber title jobberWebUri } userErrors { message } }
        }`, { quoteId, payload: await quoteText(inputMeta.__type?.inputFields ?? [], input) })
      fail('quote text', r.quoteEdit)
      const q = r.quoteEdit.quote
      return { id: q?.id ?? quoteId, quoteNumber: q?.quoteNumber ?? state.quote.quoteNumber ?? '', webUri: q?.jobberWebUri ?? '', title: q?.title ?? input.title }
    },
  }
}
