import { clientIp } from '@/lib/e-signing'
import { answererProblem, answersProblem, type RfiSnapshot } from '@/lib/rfi'
import { createAdminClient } from '@/lib/supabase/admin'

export const runtime = 'nodejs'

// room for every answer at 4,000 characters of up to 4 bytes each, plus the JSON around them
const MAX_BODY = 512 * 1024
const reply = (status: number, body: object) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } })
const NOT_FOUND = 'This RFI link isn\'t valid.'
const ANSWERED = 'This RFI was already answered.'
// answer_rfi's own validation refusals: the checks above should catch these first, so the wording is generic.
const INVALID = new Set(['answers are not valid', 'not a question of this RFI', 'answer is not valid', 'choice is out of range',
  'response is too long', 'name is required', 'email is not valid', 'too long',
  'answer does not fit the question', 'date is not valid', 'number is not valid'])

// Public, no login: the customer answers the RFI behind this link, once. The IP address and device come from this
// request, never the body. answer_rfi runs with the secret key (it is service-role only) and checks everything again.
// shortcut: no per-minute limit, a used link refuses later attempts; add one if links are ever posted publicly.
export async function POST(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  if (Number(request.headers.get('content-length') ?? 0) > MAX_BODY) return reply(413, { message: 'Your answers are too large to send.' })
  const raw = await request.text().catch(() => null)
  if (raw === null) return reply(400, { message: 'Couldn’t read your answers. Reload the page and try again.' })
  if (Buffer.byteLength(raw) > MAX_BODY) return reply(413, { message: 'Your answers are too large to send.' })
  let body: { answers?: unknown; name?: unknown; email?: unknown }
  try {
    body = JSON.parse(raw)
  } catch {
    return reply(400, { message: 'Couldn’t read your answers. Reload the page and try again.' })
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return reply(400, { message: 'Couldn’t read your answers. Reload the page and try again.' })

  const admin = createAdminClient()
  const { data, error: readError } = await admin.rpc('get_rfi_by_token', { p_token: token })
  if (readError) {
    console.error('get_rfi_by_token failed:', readError.code, readError.message)   // never log the token
    return reply(500, { message: 'Couldn’t send your answers. Try again.' })
  }
  if (!data) return reply(404, { message: NOT_FOUND })   // unknown and draft tokens alike
  const rfi = data as unknown as { snapshot: RfiSnapshot; status: string }
  if (rfi.status !== 'sent') return reply(409, { message: ANSWERED })

  const problem = answersProblem(rfi.snapshot, body.answers) ?? answererProblem(body.name, body.email)
  if (problem) return reply(400, { message: problem })

  const { error } = await admin.rpc('answer_rfi', {
    p_token: token, p_answers: body.answers as never, p_name: body.name as string, p_email: body.email as string,
    p_ip: clientIp(request.headers), p_user_agent: (request.headers.get('user-agent') ?? '').slice(0, 1000),
  })
  if (error) {
    if (error.message === 'rfi is not open') return reply(409, { message: ANSWERED })   // answered between the read and now
    if (INVALID.has(error.message)) return reply(400, { message: 'Some answers could not be accepted. Reload the page and try again.' })
    console.error('answer_rfi failed:', error.code, error.message)
    return reply(500, { message: 'Couldn’t send your answers. Try again.' })
  }
  return reply(200, { ok: true })
}
