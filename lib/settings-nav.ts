// The Settings sections (spec section 2): the rail, the phone's section list, and where old ?tab= links land.
export type SettingsSection = { href: string; label: string; hint: string; manage?: true }

export const SETTINGS_GROUPS: { label: string; sections: SettingsSection[] }[] = [
  { label: 'Company', sections: [
    { href: '/settings/company', label: 'Company', hint: 'Name, address, logo' },
    { href: '/settings/estimating', label: 'Estimating', hint: 'Tax, labor classes, standards, checks, terms' },
    { href: '/settings/purchasing', label: 'Purchasing', hint: 'Vendors and price import' },
    { href: '/settings/documents', label: 'Documents', hint: 'RFI templates, proposal email' },
  ] },
  { label: 'People', sections: [
    { href: '/settings/people', label: 'People', hint: 'Add people, roles, access', manage: true },
    { href: '/settings/roles', label: 'Roles & permissions', hint: 'Who can see and do what', manage: true },
  ] },
  { label: 'Field', sections: [
    { href: '/settings/field-rules', label: 'Field rules', hint: 'Work day, overtime, check-ins, daily logs' },
  ] },
  { label: 'Connections', sections: [
    { href: '/settings/integrations', label: 'Integrations', hint: 'Jobber, email, Microsoft 365, AI apps' },
    { href: '/settings/security', label: 'Security', hint: 'Vault activity, someone leaving' },
  ] },
  { label: 'Records', sections: [
    { href: '/settings/trash', label: 'Trash', hint: 'Deleted estimates, jobs and more; restore them' },
  ] },
]

// Bookmarks and old links: /settings?tab=<x>
const TABS: Record<string, string> = {
  users: '/settings/people', company: '/settings/company', standards: '/settings/estimating', checks: '/settings/estimating',
  'labour-classes': '/settings/estimating', vendors: '/settings/purchasing', 'rfi-templates': '/settings/documents',
  jobber: '/settings/integrations', vault: '/settings/security',
}
export const sectionForTab = (tab: string | undefined): string | null => (tab && Object.hasOwn(TABS, tab) ? TABS[tab] : null)

/** The sections a person sees: People and Roles only with Manage people. */
export const visibleGroups = (canManage: boolean) =>
  SETTINGS_GROUPS.map((g) => ({ ...g, sections: g.sections.filter((s) => canManage || !s.manage) })).filter((g) => g.sections.length > 0)
