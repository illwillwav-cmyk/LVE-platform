import { describe, expect, it, vi } from 'vitest'
import { pickerGroups, type TaskProfile } from '@/components/task/assignee-picker'

vi.mock('@/lib/view-as-actions', () => ({ removedPeopleIds: async () => [] }))

const p = (id: string, full_name: string, role: TaskProfile['role']): TaskProfile => ({ id, full_name, role })
const people = [p('o', 'Olive Office', 'office'), p('a', 'Ana Ruiz', 'tech'), p('s', 'Sam Super', 'supervisor'), p('r', 'Rex Removed', 'tech'), p('m', 'Marco K', 'tech')]
const names = (gs: ReturnType<typeof pickerGroups>) => gs.map((g) => [g.label, g.people.map((x) => x.id).join('')])

describe('pickerGroups', () => {
  it('people on this job first, then everyone else, techs first in each; removed people hidden', () => {
    expect(names(pickerGroups(people, '', new Set(['o', 'm']), new Set(['r'])))).toEqual([['On this job', 'mo'], ['Everyone else', 'as']])
  })
  it('one plain list with nobody on the job; a removed person already assigned stays; search narrows', () => {
    expect(names(pickerGroups(people, '', undefined, new Set(['r']), ['r']))).toEqual([[null, 'armso']])
    expect(names(pickerGroups(people, 'ana', new Set(['m']), new Set()))).toEqual([['Everyone else', 'a']])
  })
})
