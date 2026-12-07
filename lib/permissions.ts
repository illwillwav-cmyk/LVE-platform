// The permission catalog (spec section 3.2). Crew-safe: no money module, so tech and field screens may import it.
// The database decides (private.can); this file only labels, explains and stages edits for the Settings screens.
import type { Database } from '@/lib/database.types'

export type Permission = Database['public']['Enums']['permission']
export type Base = Database['public']['Enums']['user_role']
export type PermArea = 'money' | 'purchasing' | 'people'

type Rule = { area: PermArea; label: string; help: string; bases: Base[]; requires: Permission[] }

// Typed by the enum: a new value fails tsc until it has a label here. bases/requires must equal private.permission_rules
// (lib/permissions.test.ts reads the migration).
export const PERMISSIONS: Record<Permission, Rule> = {
  'money.costs': { area: 'money', label: 'See costs', help: 'Material costs, vendor prices, PO costs. On field roles: material costs on active jobs only.', bases: ['office', 'supervisor'], requires: [] },
  'money.labor': { area: 'money', label: 'See labor rates and labor dollars', help: 'Labor classes, labor rates and labor dollars on every job.', bases: ['office'], requires: [] },
  'money.sell': { area: 'money', label: 'See sell prices', help: 'Estimate and proposal totals, billed amounts.', bases: ['office'], requires: [] },
  'purchasing.requests': { area: 'purchasing', label: 'Answer material requests', help: 'Approve, decline and mark ordered.', bases: ['office', 'supervisor'], requires: [] },
  'purchasing.po': { area: 'purchasing', label: 'Create and send POs, manage vendors', help: 'POs, vendors and vendor prices.', bases: ['office'], requires: ['money.costs'] },
  'purchasing.receive': { area: 'purchasing', label: 'Receive and adjust stock', help: 'Receive POs and adjust inventory.', bases: ['office', 'supervisor'], requires: [] },
  'people.manage': { area: 'people', label: 'Manage people, roles and permissions', help: 'Add people, change roles, access and permissions.', bases: ['office'], requires: [] },
  'settings.edit': { area: 'people', label: 'Change company settings', help: 'Company, estimating defaults, documents, field rules, integrations.', bases: ['office'], requires: [] },
}

export const AREAS: { id: PermArea; label: string; note?: string }[] = [
  { id: 'money', label: 'Money', note: 'Job costs need costs and labor; margins need all three.' },
  { id: 'purchasing', label: 'Purchasing & POs' },
  { id: 'people', label: 'People & settings' },
]

/** Catalog order (area, then the order above): the matrix rows and the person page. */
export const PERMISSION_ORDER = AREAS.flatMap((a) => (Object.keys(PERMISSIONS) as Permission[]).filter((p) => PERMISSIONS[p].area === a.id))

export const BASE_LABEL: Record<Base, string> = { office: 'Office app', supervisor: 'Field app', tech: 'Tech app' }

/** Whether a base may ever hold a permission (the tech wall: money follows the base). */
export const canHold = (base: Base, p: Permission) => PERMISSIONS[p].bases.includes(base)

/** Why a cell is locked, or null. */
export function lockReason(base: Base, p: Permission): string | null {
  if (canHold(base, p)) return null
  if (base === 'tech') return 'Tech app: crew basics only'
  return p.startsWith('money.') ? 'Field roles never see labor or sell prices (tech wall)' : 'Only office roles can have this'
}

/** Ticking: adds what the ticked permissions need. Returns the new set and what was added for the bar's note. */
export function withRequirements(set: Iterable<Permission>): { set: Set<Permission>; added: Permission[] } {
  const out = new Set(set)
  const added: Permission[] = []
  for (const p of [...out]) for (const q of PERMISSIONS[p].requires) if (!out.has(q)) { out.add(q); added.push(q) }
  return { set: out, added }
}

/** Unticking: drops what no longer has its requirements. Returns the new set and what was dropped. */
export function withoutDependents(set: Iterable<Permission>): { set: Set<Permission>; dropped: Permission[] } {
  const out = new Set(set)
  const dropped: Permission[] = []
  for (const p of [...out]) if (PERMISSIONS[p].requires.some((q) => !out.has(q))) { out.delete(p); dropped.push(p) }
  return { set: out, dropped }
}

export type Override = 'allow' | 'deny' | undefined

/** One person's row on their page, as private.can decides it: base, then the override, then the role, then requirements. */
export function effectiveRow(base: Base, rolePerms: ReadonlySet<Permission>, overrides: Partial<Record<Permission, Override>>, p: Permission):
  { on: boolean; source: 'role' | 'allow' | 'deny' | 'locked' | 'needs'; needs?: Permission[] } {
  if (!canHold(base, p)) return { on: false, source: 'locked' }
  const own = (q: Permission) => canHold(base, q) && (overrides[q] ? overrides[q] === 'allow' : rolePerms.has(q))
  const source = overrides[p] ?? 'role'
  if (!own(p)) return { on: false, source }
  const needs = PERMISSIONS[p].requires.filter((q) => !own(q))
  return needs.length ? { on: false, source: 'needs', needs } : { on: true, source }
}
