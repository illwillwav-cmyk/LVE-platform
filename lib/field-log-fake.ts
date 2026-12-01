// Test support for lib/field-log.test.ts, lib/daily-report.test.ts, lib/material-requests.test.ts and lib/roadblocks.test.ts: a client that behaves like the database where
// these modules care. A second insert with the same id is refused with 23505, exactly as the primary key does.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from './database.types'
import { MAX_FILE_BYTES } from './job-files'

type Row = Record<string, unknown>

export function fakeDb() {
  const state = {
    ops: [] as string[],
    rows: { job_notes: [], daily_reports: [], material_requests: [], job_files: [], roadblocks: [] } as Record<string, Row[]>,
    uploads: [] as string[],
    insertError: {} as Record<string, { code?: string; message: string } | undefined>,   // the next inserts into that table fail with this
    rpcArgs: [] as Row[],
    uploadFails: [] as boolean[],   // one entry per upload, in order: true = that upload fails
    unreadable: false,              // select by id finds nothing
  }
  const db = {
    // report_roadblock: inserts a roadblock under p_id, refused like an insert into roadblocks
    rpc: async (fn: string, args: Row) => {
      state.ops.push(`rpc ${fn}`)
      state.rpcArgs.push(args)
      if (state.insertError.roadblocks) return { data: null, error: state.insertError.roadblocks }
      if (state.rows.roadblocks.some((r) => r.id === args.p_id)) return { data: null, error: { code: '23505', message: 'duplicate key value' } }
      const row = { id: args.p_id }
      state.rows.roadblocks.push(row)
      return { data: row, error: null }
    },
    from: (table: string) => ({
      insert: async (row: Row) => {
        state.ops.push(`insert ${table}`)
        if (state.insertError[table]) return { error: state.insertError[table] }
        if (row.id !== undefined && state.rows[table].some((r) => r.id === row.id)) return { error: { code: '23505', message: 'duplicate key value' } }
        state.rows[table].push(row)
        return { error: null }
      },
      select: () => ({ eq: (_column: 'id', id: string) => ({
        maybeSingle: async () => ({ data: state.unreadable ? null : state.rows[table].find((r) => r.id === id) ?? null, error: null }),
      }) }),
    }),
    storage: { from: () => ({
      upload: async (path: string) => {
        state.ops.push('upload')
        if (state.uploadFails.shift()) return { data: null, error: { message: 'timed out' } }
        state.uploads.push(path)
        return { data: { path }, error: null }
      },
    }) },
  } as unknown as SupabaseClient<Database>
  return Object.assign(state, { db })
}

export const photo1 = new File(['1'], 'one.jpg', { type: 'image/jpeg' })
export const photo2 = new File(['2'], 'two.jpg', { type: 'image/jpeg' })
export const huge = { name: 'huge.jpg', type: 'image/jpeg', size: MAX_FILE_BYTES + 1 } as File
