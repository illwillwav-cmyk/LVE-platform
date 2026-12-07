import { extractText, textKind } from '@/lib/file-text.mjs'
import { JOB_FILES_BUCKET } from '@/lib/job-files'
import { createAdminClient } from '@/lib/supabase/admin'
import { createClient } from '@/lib/supabase/server'
import { viewingAsRefusal } from '@/lib/view-as'

export const runtime = 'nodejs'

// Extracts the words in an uploaded site file once, for site search. The row and the object are read with the
// caller's own session (so only someone who may open the file gets it read); only the text is written with the
// secret key, since nobody signed in may write site_file_texts. Safe to call again: it rewrites the same row.
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const db = await createClient()
  const { data: { user } } = await db.auth.getUser()
  if (!user) return new Response(null, { status: 401 })
  const viewing = await viewingAsRefusal()   // View as is read only
  if (viewing) return Response.json({ error: viewing.message }, { status: 409 })
  const { data: file } = await db.from('site_files').select('id, file_name, mime_type, storage_path').eq('id', id).maybeSingle()
  if (!file) return new Response(null, { status: 404 })
  if (!textKind(file.file_name, file.mime_type)) return new Response(null, { status: 204 })
  const blob = await db.storage.from(JOB_FILES_BUCKET).download(file.storage_path)
  if (blob.error) return new Response(null, { status: 502 })
  let body = ''
  try { body = await extractText(new Uint8Array(await blob.data.arrayBuffer()), file.file_name, file.mime_type) }
  catch { /* a damaged or locked PDF: its name is still searchable, so store no words rather than fail */ }
  const { error } = await createAdminClient().from('site_file_texts').upsert({ file_id: file.id, body, extracted_at: new Date().toISOString() })
  if (error) return new Response(null, { status: 500 })
  return Response.json({ chars: body.length })
}
