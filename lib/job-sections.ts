// The office job page's five groups of sections. ?tab= names a section (the old tab names, so every old link still
// lands where it did), or a group, which opens its first section. Money is office only: the page is in the office layout.
export const JOB_GROUPS = [
  { id: 'overview', label: 'Overview', sections: [['overview', 'Overview']] },
  { id: 'plan-group', label: 'Work', sections: [['plans', 'Plans'], ['devices', 'Devices & cable'], ['tasks', 'Tasks'], ['plan', 'Timeline'], ['scope', 'Scope'], ['files', 'Files'], ['rfis', 'RFIs']] },
  { id: 'money', label: 'Money', sections: [['costs', 'Costs'], ['change-orders', 'Change orders'], ['materials', 'Materials']] },
  { id: 'field', label: 'Field', sections: [['field-log', 'Field log'], ['roadblocks', 'Problems']] },
  { id: 'closeout', label: 'Closeout', sections: [['closeout', 'Closeout']] },
] as const

export type JobGroup = (typeof JOB_GROUPS)[number]

// The section a ?tab= value opens, and its group; anything unknown, or in a group not shown, is Overview.
export function jobSection(tab: string | undefined, groups: readonly JobGroup[] = JOB_GROUPS): { group: JobGroup; section: string } {
  for (const group of groups) {
    if (group.id === tab) return { group, section: group.sections[0][0] }
    if (group.sections.some(([s]) => s === tab)) return { group, section: tab! }
  }
  return { group: JOB_GROUPS[0], section: 'overview' }
}
