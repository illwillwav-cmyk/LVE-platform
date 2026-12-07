import { describe, expect, it } from 'vitest'
import { JOB_GROUPS, jobSection } from './job-sections'

describe('jobSection', () => {
  it('lands every old tab link on its group and section', () => {
    const cases: [string | undefined, string, string][] = [
      ['overview', 'Overview', 'overview'],
      ['plans', 'Work', 'plans'], ['devices', 'Work', 'devices'], ['tasks', 'Work', 'tasks'], ['plan', 'Work', 'plan'], ['scope', 'Work', 'scope'], ['files', 'Work', 'files'], ['rfis', 'Work', 'rfis'],
      ['costs', 'Money', 'costs'], ['change-orders', 'Money', 'change-orders'], ['materials', 'Money', 'materials'],
      ['field-log', 'Field', 'field-log'], ['roadblocks', 'Field', 'roadblocks'],
      ['closeout', 'Closeout', 'closeout'],
      ['money', 'Money', 'costs'], ['field', 'Field', 'field-log'], ['plan-group', 'Work', 'plans'],   // a group opens its first section
      [undefined, 'Overview', 'overview'], ['nonsense', 'Overview', 'overview'],
    ]
    for (const [tab, group, section] of cases) expect([tab, jobSection(tab).group.label, jobSection(tab).section]).toEqual([tab, group, section])
  })
  it('Plans comes first in the Work group, then Devices & cable, before Tasks, and is not the Timeline section', () => {
    expect(JOB_GROUPS.find((g) => g.id === 'plan-group')!.sections.map(([s]) => s)).toEqual(['plans', 'devices', 'tasks', 'plan', 'scope', 'files', 'rfis'])
  })
  it('a group that is not shown (a service call has no Closeout) lands on Overview', () => {
    const service = JOB_GROUPS.filter((g) => g.id !== 'closeout')
    expect(jobSection('closeout', service)).toMatchObject({ group: { id: 'overview' }, section: 'overview' })
    expect(jobSection('tasks', service)).toMatchObject({ group: { id: 'plan-group' }, section: 'tasks' })
  })
})
