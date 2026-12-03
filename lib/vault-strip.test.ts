import { randomBytes } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { lineMac, readVaultKeys } from './vault-crypto'
import { restripJobberNotes, stripIncoming } from './vault-strip'

// Throwaway keys and made-up notes only.
type Note = { jobber_id: string; body: string }
function fakeAdmin(strips: { jobber_id: string; line_mac: string }[], notes: Note[], changedUnderneath = new Set<string>()) {
  const updates: Note[] = []
  const admin = {
    from: (table: string) => ({
      select: (_cols: string, opts?: { head?: boolean }) => {
        if (opts?.head) return Promise.resolve({ count: strips.length, error: null })
        const rows = table === 'vault_note_strips' ? strips : notes
        return {
          in: (_c: string, ids: string[]) => Promise.resolve({ data: rows.filter((r) => ids.includes(r.jobber_id)), error: null }),
          order: () => ({ range: () => Promise.resolve({ data: rows, error: null }) }),
        }
      },
      update: (patch: { body: string }) => ({
        eq: (_c: string, jobberId: string) => ({
          eq: () => ({
            select: () => {
              if (changedUnderneath.has(jobberId)) return Promise.resolve({ data: [], error: null })
              updates.push({ jobber_id: jobberId, body: patch.body })
              return Promise.resolve({ data: [{ id: jobberId }], error: null })
            },
          }),
        }),
      }),
    }),
  }
  return { admin: admin as never, updates }
}

describe('vault strip on Jobber import', () => {
  beforeEach(() => {
    vi.stubEnv('LVE_VAULT_KEY', randomBytes(32).toString('base64'))
    vi.stubEnv('LVE_VAULT_KEY_ID', 't')
    vi.stubEnv('LVE_VAULT_MAC_KEY', randomBytes(32).toString('base64'))
  })
  afterEach(() => vi.unstubAllEnvs())
  const mac = (line: string) => lineMac(readVaultKeys()!, line)

  it('takes moved lines out of the page before it is written, notes and the job instructions alike', async () => {
    const { admin } = fakeAdmin([{ jobber_id: 'n1', line_mac: mac('Gate code 4321') }, { jobber_id: 'instructions:j1', line_mac: mac('Alarm 9876') }], [])
    const rows = {
      jobs: [{ jobber_id: 'j1', instructions: 'Ring the bell\nAlarm 9876' }] as never,
      notes: [{ jobber_id: 'n1', body: 'Park in back\nGate code 4321' }, { jobber_id: 'n2', body: 'Gate code 4321' }] as never,
    }
    const out = await stripIncoming(admin, rows)
    expect(out.notes.map((n) => n.body)).toEqual(['Park in back', 'Gate code 4321'])   // n2 never had it moved
    expect(out.jobs[0].instructions).toBe('Ring the bell')
  })

  it('re-strips stored notes as a backstop and counts only notes it really changed', async () => {
    const strips = [{ jobber_id: 'n1', line_mac: mac('Gate code 4321') }, { jobber_id: 'n2', line_mac: mac('PIN 0420') }]
    const notes = [{ jobber_id: 'n1', body: 'Park in back\nGate code 4321' }, { jobber_id: 'n2', body: 'PIN 0420\nSide door' }]
    const { admin, updates } = fakeAdmin(strips, notes, new Set(['n2']))
    expect(await restripJobberNotes(admin)).toBe(1)
    expect(updates).toEqual([{ jobber_id: 'n1', body: 'Park in back' }])
  })

  it('stops the import when lines were moved but the vault keys are gone', async () => {
    vi.stubEnv('LVE_VAULT_MAC_KEY', '')
    const { admin } = fakeAdmin([{ jobber_id: 'n1', line_mac: 'a'.repeat(64) }], [])
    await expect(stripIncoming(admin, { jobs: [], notes: [] })).rejects.toThrow('vault key is not set')
  })
})
