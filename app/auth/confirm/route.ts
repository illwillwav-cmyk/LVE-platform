import type { EmailOtpType } from '@supabase/supabase-js'
import { NextResponse, type NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'

export async function GET(request: NextRequest) {
  const tokenHash = request.nextUrl.searchParams.get('token_hash')
  const type = request.nextUrl.searchParams.get('type') as EmailOtpType | null
  const target = request.nextUrl.clone()
  target.search = ''
  if (tokenHash && type) {
    const supabase = await createClient()
    const { error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash })
    if (!error) {
      target.pathname = '/auth/set-password'
      return NextResponse.redirect(target)
    }
  }
  target.pathname = '/login'
  target.searchParams.set('error', 'invite')
  return NextResponse.redirect(target)
}
