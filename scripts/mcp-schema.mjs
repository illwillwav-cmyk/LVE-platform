// Writes lib/mcp/schema.json (table -> columns, function -> arg names) from lib/database.types.ts.
// Run by `npm run db:types`. Blocked names are left out (keep in step with blockedTable/blockedFunction in lib/mcp/general.ts).
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const BLOCKED_TABLES = ['jobber_connection', 'webauthn_credentials', 'site_credentials', 'site_credential_versions', 'credential_events', 'push_subscriptions']
const BLOCKED_FUNCTIONS = ['sign_proposal', 'claim_jobber_refresh', 'claim_jobber_sync', 'publish_proposal', 'publish_project_proposal', 'send_rfi', 'accept_estimate_to_job', 'accept_project_to_jobs', 'approve_change_order', 'create_job',
  'answer_rfi', 'get_proposal_by_token', 'get_rfi_by_token', 'mark_proposal_viewed', 'mark_rfi_viewed', 'save_push_subscription']
const blockedTable = (n) => BLOCKED_TABLES.includes(n) || n.startsWith('vault_')
const blockedFunction = (n) => BLOCKED_FUNCTIONS.includes(n) || n.startsWith('vault_')
const keys = (s) => [...s.matchAll(/"(\w+)"\??:/g)].map((m) => m[1])

export function generateSchema(text) {
  const start = text.indexOf('"public": {')
  const pub = text.slice(start)
  const part = (a, b) => { const i = pub.indexOf(`${a}: {`); return pub.slice(i, pub.indexOf(`${b}: {`, i)) }
  const tables = {}
  for (const sec of [part('Tables', 'Views'), part('Views', 'Functions')]) {
    for (const m of sec.matchAll(/(?:^ {12}|\},)"(\w+)": \{\n\s*Row: \{\n(.*)\n/gm)) if (!blockedTable(m[1])) tables[m[1]] = keys(m[2])
  }
  const functions = {}
  for (const m of part('Functions', 'Enums').matchAll(/^"(\w+)":\n\{ Args: (.*?); Returns/gm)) if (!blockedFunction(m[1])) functions[m[1]] = keys(m[2])
  return { tables, functions }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const out = generateSchema(readFileSync('lib/database.types.ts', 'utf8'))
  writeFileSync('lib/mcp/schema.json', JSON.stringify(out, null, 1) + '\n')
  console.log(`schema.json: ${Object.keys(out.tables).length} tables, ${Object.keys(out.functions).length} functions`)
}
