export interface JobberProduct {
  id: string
  name: string
  description: string | null
  category: string
  internalUnitCost: number | null // Jobber's COST, dollars
  defaultUnitCost: number // Jobber's PRICE, dollars — despite the name. Never stored as cost.
}
export interface JobberProperty {
  id: string
  street1: string
  street2: string
  city: string
  province: string
  postalCode: string
  country: string
  details?: JobberPropertyDetails // absent when Jobber's API did not offer the detail fields
}
// A type, not an interface, so it passes as JSON to Supabase.
export type JobberField = { label: string; value: string }
export interface JobberPropertyDetails { name: string; isBilling: boolean; customFields: JobberField[]; url: string }
export interface JobberCustomerDetails {
  firstName: string
  lastName: string
  isCompany: boolean
  isLead: boolean
  leadSource: string
  emails: { address: string; label: string; primary: boolean }[]
  phones: { number: string; label: string; primary: boolean; smsAllowed: boolean }[]
  billing: { street1: string; street2: string; city: string; province: string; postalCode: string; country: string } | null
  tags: string[]
  customFields: JobberField[]
  url: string
  updatedAt: string | null
}
// One row of a customer's Jobber history, read live when the office opens the customer or site.
export interface JobberHistoryItem {
  id: string
  kind: 'request' | 'quote' | 'job' | 'visit' | 'invoice'
  number: string
  title: string
  status: string
  date: string | null
  endDate: string | null
  totalCents: number | null
  url: string
  propertyId: string | null // Jobber's property id
}
export interface JobberNote {
  id: string
  kind: 'job' | 'visit' | 'customer'
  body: string
  author: string
  createdAt: string | null
  url: string
}
export interface JobberJob {
  id: string
  number: number
  title: string
  status: string
  startAt: string | null
  endAt: string | null
  completedAt: string | null
  totalCents: number | null // office only
  instructions: string
  url: string
  updatedAt: string | null
  clientId: string
  propertyId: string | null
  notes: JobberNote[] // job and visit notes
}
// A job's own detail rows. Money in cents, durations in minutes, an absent timestamp is null.
export interface JobberJobDetails {
  jobId: string
  // Kinds Jobber holds more of than were fetched (the list was capped), e.g. 'time sheets'.
  partial?: string[]
  lineItems: { id: string; name: string; description: string; quantity: number; unitPriceCents: number | null; totalCents: number | null; taxable: boolean }[]
  visits: { id: string; title: string; status: string; startAt: string | null; endAt: string | null; completedAt: string | null; assignees: string[] }[]
  timeEntries: { id: string; userName: string; startAt: string | null; endAt: string | null; minutes: number | null; note: string; visitId: string | null }[]
  expenses: { id: string; title: string; description: string; totalCents: number | null; date: string | null; enteredBy: string }[]
}
export interface JobberCustomer {
  id: string
  name: string
  companyName: string
  email: string
  phone: string
  isArchived: boolean
  properties: JobberProperty[] // always complete
  details?: JobberCustomerDetails // absent when Jobber's API did not offer the detail fields
}
export interface Page<T> {
  nodes: T[]
  nextCursor: string | null
}
export interface JobberQuoteLineInput {
  name: string
  description: string
  quantity: number
  unitPrice: number // sell price per unit in dollars
  taxable?: boolean
  textOnly?: boolean // a $0 text row (Inclusions/Exclusions)
  saveToProductsAndServices?: boolean
}
export interface JobberQuoteInput {
  clientId: string
  propertyId?: string | null
  title: string
  message?: string
  // The quote's Introduction (title + body). Sent to Jobber's introduction field(s); without one, the body leads the message.
  introduction?: { title: string; body: string }
  lineItems: JobberQuoteLineInput[]
}
export interface JobberQuoteResult {
  id: string
  quoteNumber: string
  webUri: string
  title: string
}
export interface JobberClient {
  getAccount(): Promise<{ id: string; name: string }>
  listProducts(after: string | null): Promise<Page<JobberProduct>>
  listCustomers(after: string | null): Promise<Page<JobberCustomer>>
  createDraftQuote(input: JobberQuoteInput): Promise<JobberQuoteResult>
  // Rewrite a draft quote's title, message, introduction and lines to match input. null: the quote is no longer a draft
  // (Jobber edits only drafts). Throws JobberQuoteUpdateUnsupported when Jobber's schema lacks the edit mutations.
  updateDraftQuote(quoteId: string, input: JobberQuoteInput): Promise<JobberQuoteResult | null>
  listHistory(clientId: string): Promise<JobberHistoryItem[]>
  // 10 jobs a page (Jobber's per-query cost limit). clientNotes: the customer notes of each distinct client on the page, by Jobber client id.
  // skipped: the note kinds Jobber's schema did not offer, or whose fetch failed on this page.
  listJobs(after: string | null): Promise<Page<JobberJob> & { total: number; clientNotes: Record<string, JobberNote[]>; skipped: string[] }>
  // Details of up to DETAILS_PAGE_SIZE (2) jobs by Jobber id. skipped: the kinds Jobber's schema did not offer
  // ('line items', 'visits', 'time sheets', 'expenses'). missing: asked-for job ids Jobber did not return.
  listJobDetails(jobIds: string[]): Promise<{ details: JobberJobDetails[]; skipped: string[]; missing: string[] }>
  // Set by listCustomers when the detail fields had to be dropped; the sync records it.
  detailsWarning?: string
}

/** Jobber's schema has no way to edit a quote's lines from here: push makes a fresh draft instead. */
export class JobberQuoteUpdateUnsupported extends Error {}
