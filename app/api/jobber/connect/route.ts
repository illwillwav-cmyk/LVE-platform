import { randomBytes } from 'node:crypto'
import { NextResponse } from 'next/server'
import { ForbiddenError, requireOffice } from '@/lib/auth'
import { isJobberFake } from '@/lib/jobber'
import { jobberAuthorizeUrl } from '@/lib/jobber/live'

export async function GET() {
  try {
    await requireOffice()
  } catch (e) {
    if (e instanceof ForbiddenError) return new NextResponse('Forbidden', { status: 403 })
    throw e
  }
  const site = process.env.NEXT_PUBLIC_SITE_URL!
  const redirectUri = `${site}/api/jobber/callback`
  const state = randomBytes(32).toString('hex')
  // With sample data there is no Jobber to visit: go straight to our own callback.
  const target = isJobberFake()
    ? `${redirectUri}?code=fake&state=${state}`
    : jobberAuthorizeUrl(process.env.JOBBER_CLIENT_ID ?? '', redirectUri, state)
  const res = NextResponse.redirect(target)
  res.cookies.set('jobber_state', state, {
    httpOnly: true,
    secure: site.startsWith('https:'),
    sameSite: 'lax', // must survive the top-level redirect back from Jobber
    path: '/api/jobber',
    maxAge: 600,
  })
  return res
}
