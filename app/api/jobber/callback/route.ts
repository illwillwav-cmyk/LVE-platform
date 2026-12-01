import { NextResponse, type NextRequest } from 'next/server'
import { ForbiddenError, requireOffice } from '@/lib/auth'
import { getJobberClient, getJobberTokens, isJobberFake } from '@/lib/jobber'
import { createAdminClient } from '@/lib/supabase/admin'

export async function GET(request: NextRequest) {
  try {
    await requireOffice()
  } catch (e) {
    if (e instanceof ForbiddenError) return new NextResponse('Forbidden', { status: 403 })
    throw e
  }
  const code = request.nextUrl.searchParams.get('code')
  const state = request.nextUrl.searchParams.get('state')
  const expected = request.cookies.get('jobber_state')?.value
  if (!code || !state || !expected || state !== expected)
    return new NextResponse('Jobber connection failed: the request did not come from this app. Try Connect again.', { status: 400 })

  try {
    if (!isJobberFake()) await getJobberTokens().exchangeCode(code, `${process.env.NEXT_PUBLIC_SITE_URL}/api/jobber/callback`)
    const account = await getJobberClient().getAccount()
    const { error } = await createAdminClient()
      .from('jobber_connection')
      .update({ account_id: account.id, account_name: account.name, needs_reauth: false })
      .eq('id', true)
    if (error) throw new Error(`could not save the account (${error.code})`)
  } catch (e) {
    // Messages from lib/jobber never contain tokens or the client secret.
    return new NextResponse(`Jobber connection failed: ${e instanceof Error ? e.message : 'unknown error'}`, { status: 502 })
  }

  const res = NextResponse.redirect(new URL('/settings?tab=jobber', request.url))
  res.cookies.delete({ name: 'jobber_state', path: '/api/jobber' })
  return res
}
