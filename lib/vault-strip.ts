// Server only. Lines moved from a Jobber note into the vault come back with every Jobber import (Jobber still has
// them; LVE never writes to Jobber). The import route takes them out of Jobber's text before it is written
// (stripIncoming), and re-strips stored notes after each page as a backstop (restripJobberNotes).
import type { JobRows } from '@/lib/jobber/sync'
import { fetchAll } from '@/lib/paging'
import type { createAdminClient } from '@/lib/supabase/admin'
import { readVaultKeys, stripLines, type VaultKeys } from '@/lib/vault-crypto'

type Admin = ReturnType<typeof createAdminClient>
type Strips = Map<string, Set<string>>

async function readStrips(admin: Admin, jobberIds?: string[]): Promise<Strips> {
  const rows: { jobber_id: string; line_mac: string }[] = []
  if (jobberIds) {
    for (let i = 0; i < jobberIds.length; i += 100) {
      const { data, error } = await admin.from('vault_note_strips').select('jobber_id, line_mac').in('jobber_id', jobberIds.slice(i, i + 100))
      if (error) throw new Error('Could not read the moved vault lines.')
      rows.push(...data)
    }
  } else {
    rows.push(...await fetchAll<{ jobber_id: string; line_mac: string }>((a, b) =>
      admin.from('vault_note_strips').select('jobber_id, line_mac').order('id').range(a, b)))
  }
  const map: Strips = new Map()
  for (const r of rows) map.set(r.jobber_id, (map.get(r.jobber_id) ?? new Set()).add(r.line_mac))
  return map
}

// No key but lines were moved: the import must stop rather than write them back.
async function keysOrStop(admin: Admin): Promise<VaultKeys | null> {
  const vk = readVaultKeys()
  if (vk) return vk
  const { count, error } = await admin.from('vault_note_strips').select('id', { count: 'exact', head: true })
  if (error || (count ?? 0) > 0) throw new Error('The vault key is not set, so passwords moved out of Jobber notes could come back. Set it before importing.')
  return null
}

/** A page of Jobber rows with every moved line taken out of note bodies (and a job's instructions, the same text). */
export async function stripIncoming(admin: Admin, rows: JobRows): Promise<JobRows> {
  const vk = await keysOrStop(admin)
  if (!vk) return rows
  const strips = await readStrips(admin, [...rows.notes.map((n) => n.jobber_id), ...rows.jobs.map((j) => `instructions:${j.jobber_id}`)])
  if (strips.size === 0) return rows
  const clean = (key: string, text: string) => (strips.has(key) ? stripLines(vk, text, strips.get(key)!) : text)
  return {
    jobs: rows.jobs.map((j) => ({ ...j, instructions: clean(`instructions:${j.jobber_id}`, j.instructions) })),
    notes: rows.notes.map((n) => ({ ...n, body: clean(n.jobber_id, n.body) })),
  }
}

/** Backstop after each page: re-strips stored Jobber notes that have moved lines. Returns how many it changed (a
 *  note changed underneath between read and write is skipped, not counted). One retry on a failed write. */
export async function restripJobberNotes(admin: Admin): Promise<number> {
  const vk = await keysOrStop(admin)
  if (!vk) return 0
  const strips = await readStrips(admin)
  const ids = [...strips.keys()]
  let changed = 0
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await admin.from('jobber_notes').select('jobber_id, body').in('jobber_id', ids.slice(i, i + 100))
    if (error) throw new Error('Could not read the Jobber notes to clean.')
    for (const n of data) {
      const body = stripLines(vk, n.body, strips.get(n.jobber_id)!)
      if (body === n.body) continue
      const write = () => admin.from('jobber_notes').update({ body }).eq('jobber_id', n.jobber_id).eq('body', n.body).select('id')
      let r = await write()
      if (r.error) r = await write()
      if (r.error) throw new Error('Could not clean a Jobber note.')
      changed += r.data.length
    }
  }
  return changed
}
