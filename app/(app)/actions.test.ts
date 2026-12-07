import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { addPerson, resetPassword, sendProjectProposal, sendProposal, setAccess } from './actions'
import { ForbiddenError, requireOffice } from '@/lib/auth'
import { fetchEstimateData } from '@/lib/estimate-data'
import { example, line } from '@/lib/estimate-fixture'
import { fetchProject, type PhaseRow } from '@/lib/project'

const { admin, profileUpsert, profileFound, assigneesDelete } = vi.hoisted(() => {
  const profileUpsert = vi.fn()
  const profileFound = vi.fn()
  const assigneesDelete = vi.fn()
  const admin = {
    auth: { admin: { createUser: vi.fn(), deleteUser: vi.fn(), updateUserById: vi.fn() } },
    from: vi.fn(() => ({
      upsert: profileUpsert,
      select: () => ({ eq: () => ({ maybeSingle: profileFound }) }),
      delete: () => ({ eq: assigneesDelete }),
    })),
  }
  return { admin, profileUpsert, profileFound, assigneesDelete }
})

// No View as cookie: the actions' read-only guard lets them through (lib/view-as-guard.test.ts covers it).
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => undefined }) }))
vi.mock('@/lib/auth', () => {
  class ForbiddenError extends Error {}
  return { ForbiddenError, requireOffice: vi.fn() }
})
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => admin }))
vi.mock('@/lib/estimate-data', async (actual) => ({ ...(await actual<object>()), fetchEstimateData: vi.fn() }))
vi.mock('@/lib/project', async (actual) => ({ ...(await actual<object>()), fetchProject: vi.fn() }))

const input = { email: 'a@example.test', fullName: 'A', role: 'tech' as const }
// Three groups of four from an alphabet without look-alikes (no 0/o, 1/l/i).
const STARTING = /^[a-hjkmnp-z2-9]{4}-[a-hjkmnp-z2-9]{4}-[a-hjkmnp-z2-9]{4}$/

describe('addPerson', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(requireOffice).mockResolvedValue({ supabase: {} as never, userId: 'u1' })
    admin.auth.admin.createUser.mockResolvedValue({ data: { user: { id: 'u9' } }, error: null })
    profileUpsert.mockResolvedValue({ error: null })
    profileFound.mockResolvedValue({ data: null, error: null })
  })

  it('refuses a caller who is not office and creates nothing', async () => {
    vi.mocked(requireOffice).mockRejectedValue(new ForbiddenError())
    expect(await addPerson({ ...input, role: 'office' })).toEqual({ ok: false, message: expect.any(String) })
    expect(admin.auth.admin.createUser).not.toHaveBeenCalled()
  })

  it('creates a confirmed login with a readable starting password, flags it, and writes the profile', async () => {
    const result = await addPerson(input)
    if (!result.ok) throw new Error(result.message)
    expect(result.password).toMatch(STARTING)
    expect(admin.auth.admin.createUser).toHaveBeenCalledWith({
      email: 'a@example.test',
      password: result.password,
      email_confirm: true,
      app_metadata: { must_change_password: true },
    })
    expect(profileUpsert).toHaveBeenCalledWith({ id: 'u9', full_name: 'A', role: 'tech' }, { onConflict: 'id' })
  })

  it('gives each person a different starting password', async () => {
    const a = await addPerson(input)
    const b = await addPerson(input)
    expect(a.ok && b.ok && a.password !== b.password).toBe(true)
  })

  it('adds a supervisor with that role', async () => {
    expect(await addPerson({ ...input, role: 'supervisor' })).toMatchObject({ ok: true })
    expect(profileUpsert).toHaveBeenCalledWith({ id: 'u9', full_name: 'A', role: 'supervisor' }, { onConflict: 'id' })
  })

  it('says plainly when the email already has a login, and touches no profile', async () => {
    admin.auth.admin.createUser.mockResolvedValue({
      data: { user: null },
      error: { code: 'email_exists', message: 'A user with this email address has already been registered' },
    })
    expect(await addPerson(input)).toEqual({
      ok: false,
      message: 'a@example.test already has a login. Use Reset password on their row.',
    })
    expect(profileUpsert).not.toHaveBeenCalled()
  })

  it('reports another failure instead of throwing', async () => {
    admin.auth.admin.createUser.mockResolvedValue({ data: { user: null }, error: { message: 'boom' } })
    expect(await addPerson(input)).toEqual({ ok: false, message: 'boom' })
    expect(profileUpsert).not.toHaveBeenCalled()
  })

  it('removes the new login when the profile write fails', async () => {
    profileUpsert.mockResolvedValue({ error: { message: 'no profile' } })
    expect(await addPerson(input)).toEqual({ ok: false, message: 'no profile' })
    expect(admin.auth.admin.deleteUser).toHaveBeenCalledWith('u9')
  })

  it('never deletes a user who already had a profile when the profile write fails', async () => {
    profileUpsert.mockResolvedValue({ error: { message: 'no profile' } })
    profileFound.mockResolvedValue({ data: { id: 'u9' }, error: null })
    expect(await addPerson(input)).toEqual({ ok: false, message: 'no profile' })
    expect(admin.auth.admin.deleteUser).not.toHaveBeenCalled()
  })
})

describe('resetPassword', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(requireOffice).mockResolvedValue({ supabase: {} as never, userId: 'u1' })
    admin.auth.admin.updateUserById.mockResolvedValue({ data: { user: { id: 'u2' } }, error: null })
  })

  it('refuses a caller who is not office and changes nothing', async () => {
    vi.mocked(requireOffice).mockRejectedValue(new ForbiddenError())
    expect(await resetPassword('u2')).toEqual({ ok: false, message: expect.any(String) })
    expect(admin.auth.admin.updateUserById).not.toHaveBeenCalled()
  })

  it('refuses to reset your own password', async () => {
    expect(await resetPassword('u1')).toEqual({ ok: false, message: expect.any(String) })
    expect(admin.auth.admin.updateUserById).not.toHaveBeenCalled()
  })

  it('sets a new starting password and flags it, leaving any ban as it is', async () => {
    const result = await resetPassword('u2')
    if (!result.ok) throw new Error(result.message)
    expect(result.password).toMatch(STARTING)
    // No ban_duration, so a removed person stays removed. email_confirm lets a never-accepted email invite sign in.
    expect(admin.auth.admin.updateUserById).toHaveBeenCalledWith('u2', {
      password: result.password,
      email_confirm: true,
      app_metadata: { must_change_password: true },
    })
    expect(admin.from).not.toHaveBeenCalled()
  })

  it('reports a failure instead of throwing', async () => {
    admin.auth.admin.updateUserById.mockResolvedValue({ data: { user: null }, error: { message: 'boom' } })
    expect(await resetPassword('u2')).toEqual({ ok: false, message: 'boom' })
  })
})

describe('setAccess', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(requireOffice).mockResolvedValue({ supabase: {} as never, userId: 'u1' })
    admin.auth.admin.updateUserById.mockResolvedValue({ data: { user: { id: 'u2' } }, error: null })
    assigneesDelete.mockResolvedValue({ error: null })
  })

  it('refuses a caller who is not office and changes nothing', async () => {
    vi.mocked(requireOffice).mockRejectedValue(new ForbiddenError())
    expect(await setAccess('u2', false)).toEqual({ ok: false, message: expect.any(String) })
    expect(admin.auth.admin.updateUserById).not.toHaveBeenCalled()
    expect(assigneesDelete).not.toHaveBeenCalled()
  })

  it('refuses to remove your own access', async () => {
    expect(await setAccess('u1', false)).toEqual({ ok: false, message: expect.any(String) })
    expect(admin.auth.admin.updateUserById).not.toHaveBeenCalled()
  })

  it('removing bans the login for good and takes them off every task, and nothing else', async () => {
    expect(await setAccess('u2', false)).toEqual({ ok: true })
    expect(admin.auth.admin.updateUserById).toHaveBeenCalledWith('u2', { ban_duration: '876000h' })
    expect(admin.from).toHaveBeenCalledWith('task_assignees')
    expect(admin.from).toHaveBeenCalledTimes(1) // time entries, notes and reports stay
    expect(assigneesDelete).toHaveBeenCalledWith('user_id', 'u2')
    expect(admin.auth.admin.deleteUser).not.toHaveBeenCalled()
  })

  it('reports a failed ban after taking them off their tasks, so Remove can be tried again', async () => {
    admin.auth.admin.updateUserById.mockResolvedValue({ data: { user: null }, error: { message: 'boom' } })
    expect(await setAccess('u2', false)).toEqual({ ok: false, message: 'boom' })
    expect(assigneesDelete).toHaveBeenCalledWith('user_id', 'u2')
  })

  it('reports a failed task removal and does not ban', async () => {
    assigneesDelete.mockResolvedValue({ error: { message: 'nope' } })
    expect(await setAccess('u2', false)).toEqual({ ok: false, message: 'nope' })
    expect(admin.auth.admin.updateUserById).not.toHaveBeenCalled()
  })

  it('restoring lifts the ban and assigns nothing', async () => {
    expect(await setAccess('u2', true)).toEqual({ ok: true })
    expect(admin.auth.admin.updateUserById).toHaveBeenCalledWith('u2', { ban_duration: 'none' })
    expect(admin.from).not.toHaveBeenCalled()
  })
})

const { rpc, estimateUpdate, db } = vi.hoisted(() => {
  const rpc = vi.fn()
  const estimateUpdate = vi.fn()
  // proposals and company_settings answer a select chain; estimates answers update(...).eq(...).select(...)
  const rows: Record<string, unknown> = {
    proposals: { price_display: 'lump_sum', scope: 'Scope text', inclusions: '', exclusions: '', terms: '' },
    company_settings: { company_name: 'Co', address: '', phone: '', email: '' },
  }
  const select = (table: string) => {
    const q = { eq: () => q, maybeSingle: async () => ({ data: rows[table], error: null }), single: async () => ({ data: rows[table], error: null }) }
    return q
  }
  const db = {
    rpc,
    from: (table: string) => ({
      select: () => select(table),
      update: (patch: unknown) => {
        estimateUpdate(patch)
        return { eq: () => ({ select: async () => ({ data: [{ id: 'e1' }], error: null }) }) }
      },
    }),
  }
  return { rpc, estimateUpdate, db }
})

describe('sendProposal', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'http://site.test')
    vi.mocked(requireOffice).mockResolvedValue({ supabase: db as never, userId: 'u1' })
    rpc.mockResolvedValue({ error: null })
    // the worked example plus one base line of quantity 1 with no cost and no hours
    vi.mocked(fetchEstimateData).mockResolvedValue({
      ...example, lines: [...example.lines, line({ id: 'l9', section_id: 's1', sort_order: 9, description: 'Free text' })],
    })
  })

  it('asks for confirmation instead of sending lines priced at nothing', async () => {
    expect(await sendProposal('e1')).toEqual({ ok: false, needsConfirm: 1 })
    expect(rpc).not.toHaveBeenCalled(); expect(estimateUpdate).not.toHaveBeenCalled()
  })
  it('sends once the warning is confirmed', async () => {
    expect(await sendProposal('e1', { confirmWarnings: true })).toEqual({ ok: true, url: expect.stringMatching(/\/p\/[\w-]{43}$/) })
    expect(rpc).toHaveBeenCalledWith('publish_proposal', expect.objectContaining({ p_version_id: 'v1' }))
    expect(estimateUpdate).toHaveBeenCalledWith({ value_cents: 593188 })
  })
  it('refuses a locked version and writes nothing', async () => {
    vi.mocked(fetchEstimateData).mockResolvedValue({ ...example, version: { ...example.version, locked_at: '2026-11-13' } })
    expect(await sendProposal('e1')).toEqual({ ok: false, message: expect.any(String) })
    expect(rpc).not.toHaveBeenCalled(); expect(estimateUpdate).not.toHaveBeenCalled()
  })
  it('refuses when the base sections have no lines', async () => {
    vi.mocked(fetchEstimateData).mockResolvedValue({ ...example, lines: example.lines.filter((l) => l.section_id !== 's1') })
    expect(await sendProposal('e1')).toEqual({ ok: false, message: expect.any(String) })
    expect(rpc).not.toHaveBeenCalled()
  })
  it('refuses a caller who is not office', async () => {
    vi.mocked(requireOffice).mockRejectedValue(new ForbiddenError())
    expect(await sendProposal('e1')).toEqual({ ok: false, message: expect.any(String) })
  })
  describe('the proposal date', () => {
    // 2 am on the 14th in Arizona (the server's own clock is UTC). A sender's date a day behind is still trusted.
    beforeEach(() => vi.useFakeTimers({ now: new Date('2026-11-14T02:00:00-07:00'), toFake: ['Date'] }))
    afterEach(() => vi.useRealTimers())
    const sentDate = () => (rpc.mock.calls[0][1] as { p_snapshot: { date: string } }).p_snapshot.date

    it("is the sender's own date", async () => {
      await sendProposal('e1', { confirmWarnings: true, today: '2026-11-13' })
      expect(sentDate()).toBe('2026-11-13')
    })
    it('falls back to the Arizona date when the sent date is not YYYY-MM-DD', async () => {
      await sendProposal('e1', { confirmWarnings: true, today: '13/11/2026' })
      expect(sentDate()).toBe('2026-11-14')
    })
    it('falls back to the Arizona date when the sent date is more than a day off', async () => {
      await sendProposal('e1', { confirmWarnings: true, today: '2026-01-01' })
      expect(sentDate()).toBe('2026-11-14')
    })
    it('at 11:30 pm in Arizona the fallback is still that day, though UTC is on the next', async () => {
      vi.setSystemTime(new Date('2026-11-15T06:30:00Z'))
      await sendProposal('e1', { confirmWarnings: true, today: 'bad' })
      expect(sentDate()).toBe('2026-11-14')
    })
  })
})

describe('sendProjectProposal', () => {
  // project P (no lines) with phase 1 (draft), phase 2 (draft) and phase 3 (declined), each phase the worked example
  const phaseRow = (n: number, status: PhaseRow['status']): PhaseRow =>
    ({ id: `ph${n}`, phase_no: n, title: `Building ${n}`, estimate_number: 1005 + n, status, value_cents: 0, job: null })
  const phaseData = (id: string) => ({ ...example, estimate: { ...example.estimate, id, parent_estimate_id: 'P', phase_no: Number(id.slice(2)) },
    version: { ...example.version, id: `v-${id}` } })
  const projectData = { ...example, estimate: { ...example.estimate, id: 'P', is_project: true, title: 'Campus' }, sections: [], lines: [], components: [],
    version: { ...example.version, id: 'v-P' } }
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'http://site.test')
    vi.mocked(requireOffice).mockResolvedValue({ supabase: db as never, userId: 'u1' })
    rpc.mockResolvedValue({ error: null })
    vi.mocked(fetchProject).mockResolvedValue({ project: projectData.estimate, phases: [phaseRow(2, 'draft'), phaseRow(1, 'draft'), phaseRow(3, 'declined')],
      jobNumber: null, sentPhaseNos: null })
    vi.mocked(fetchEstimateData).mockImplementation(async (_db, id) => (id === 'P' ? projectData : phaseData(id)))
  })

  it('refuses a tech', async () => {
    vi.mocked(requireOffice).mockRejectedValue(new ForbiddenError())
    expect(await sendProjectProposal('P')).toEqual({ ok: false, message: expect.any(String) })
    expect(rpc).not.toHaveBeenCalled()
  })
  it('refuses an open phase with no lines and sends nothing', async () => {
    vi.mocked(fetchEstimateData).mockImplementation(async (_db, id) =>
      (id === 'P' ? projectData : id === 'ph2' ? { ...phaseData(id), lines: [] } : phaseData(id)))
    expect(await sendProjectProposal('P')).toEqual({ ok: false, message: 'Phase 2 has no lines. Add a line or mark it Declined.' })
    expect(rpc).not.toHaveBeenCalled(); expect(estimateUpdate).not.toHaveBeenCalled()
  })
  it('sends the open phases in phase order with a snapshot that matches them', async () => {
    expect(await sendProjectProposal('P', { confirmWarnings: true })).toEqual({ ok: true, url: expect.stringMatching(/\/p\/[\w-]{43}$/) })
    expect(rpc).toHaveBeenCalledTimes(1)
    const [fn, args] = rpc.mock.calls[0] as [string, { p_project_id: string; p_phase_ids: string[]; p_snapshot: { phases: { phaseNo: number }[] } }]
    expect(fn).toBe('publish_project_proposal')
    expect(args.p_project_id).toBe('P'); expect(args.p_phase_ids).toEqual(['ph1', 'ph2'])
    expect(args.p_snapshot.phases.map((p) => p.phaseNo)).toEqual([1, 2])
    expect(estimateUpdate).toHaveBeenCalledTimes(2); expect(estimateUpdate).toHaveBeenCalledWith({ value_cents: 593188 })
  })
})
