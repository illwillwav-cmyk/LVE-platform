import type { SupabaseClient } from '@supabase/supabase-js'
import { Upload, type DetailedError } from 'tus-js-client'
import { READ_ONLY_AS, readOnlyMessage } from './supabase/read-only'

// Supabase's resumable (TUS) endpoint takes chunks of exactly 6 MB; a file that fits in one goes up in one request.
export const CHUNK_BYTES = 6 * 1024 * 1024
export const CANCELLED = 'Upload cancelled.'

export type UploadOptions = { contentType?: string; onProgress?: (percent: number) => void; signal?: AbortSignal }

// Resolves like storage.upload(): `{ error }`, never rejects for a failed upload. Chunks retry by themselves after a
// dropped connection; a page reload starts over (the object's path is new on each try, so there is nothing to resume).
export async function uploadFile(db: SupabaseClient<any>, bucket: string, path: string, file: File | Blob, // eslint-disable-line @typescript-eslint/no-explicit-any
  o: UploadOptions = {}): Promise<{ error: Error | null }> {
  if (o.signal?.aborted) return { error: new Error(CANCELLED) }
  if (file.size <= CHUNK_BYTES) {
    const { error } = await db.storage.from(bucket).upload(path, file, { contentType: o.contentType })
    if (!error) o.onProgress?.(100)
    return { error }
  }
  const viewingAs = (db as unknown as Record<symbol, string | undefined>)[READ_ONLY_AS]
  if (viewingAs) throw new Error(readOnlyMessage(viewingAs))   // as storage.upload() does on a read-only client
  const token = async () => (await db.auth.getSession()).data.session?.access_token
  if (!(await token())) return { error: new Error('Signed out. Sign in again to upload.') }
  return new Promise((resolve) => {
    const up = new Upload(file, {
      endpoint: `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/upload/resumable`,
      headers: { apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? '', 'x-upsert': 'false' },
      // a big file can outlast the hour a sign-in token lasts: each chunk asks for the current one
      onBeforeRequest: async (req) => req.setHeader('authorization', `Bearer ${await token()}`),
      chunkSize: CHUNK_BYTES,
      retryDelays: [0, 3000, 5000, 10000, 20000],
      uploadDataDuringCreation: true,
      storeFingerprintForResuming: false,
      metadata: { bucketName: bucket, objectName: path, cacheControl: '3600', ...(o.contentType ? { contentType: o.contentType } : {}) },
      onProgress: (sent, total) => o.onProgress?.(Math.floor((sent / total) * 100)),
      onSuccess: () => resolve({ error: null }),
      onError: (e) => resolve({ error: new Error(storageMessage(e) ?? 'The upload stopped. Check the connection and try again.', { cause: e }) }),
    })
    o.signal?.addEventListener('abort', () => { up.abort(true).catch(() => {}); resolve({ error: new Error(CANCELLED) }) }, { once: true })
    up.start()
  })
}

// Storage's own words ("The resource already exists", "new row violates row-level security policy"), not tus's request dump.
function storageMessage(e: Error | DetailedError): string | undefined {
  try {
    const message = JSON.parse(('originalResponse' in e && e.originalResponse?.getBody()) || '').message
    return typeof message === 'string' ? message : undefined
  } catch {
    return undefined
  }
}
