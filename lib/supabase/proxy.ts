import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'
import type { Database } from '@/lib/database.types'

export async function updateSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({
    request,
  })

  // With Fluid compute, don't put this client in a global environment
  // variable. Always create a new one on each request.
  const supabase = createServerClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet, headers) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value))
          supabaseResponse = NextResponse.next({
            request,
          })
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          )
          Object.entries(headers).forEach(([key, value]) =>
            supabaseResponse.headers.set(key, value)
          )
        },
      },
    }
  )

  // Do not run code between createServerClient and
  // supabase.auth.getClaims(). A simple mistake could make it very hard to debug
  // issues with users being randomly logged out.

  // IMPORTANT: If you remove getClaims() and you use server-side rendering
  // with the Supabase client, your users may be randomly logged out.
  const { data } = await supabase.auth.getClaims()

  const user = data?.claims

  // The connector authenticates with its own bearer token (no cookies) and answers its own 401/403; discovery is public.
  if (request.nextUrl.pathname === '/api/mcp' || request.nextUrl.pathname.startsWith('/api/mcp/') || request.nextUrl.pathname.startsWith('/.well-known/')) {
    return supabaseResponse
  }

  if (
    !user &&
    !request.nextUrl.pathname.startsWith('/login') &&
    !request.nextUrl.pathname.startsWith('/auth') &&
    !request.nextUrl.pathname.startsWith('/p/') &&
    !request.nextUrl.pathname.startsWith('/r/')
  ) {
    // no user, potentially respond by redirecting the user to the login page
    const url = request.nextUrl.clone()
    // The AI-app consent page comes back to itself after sign-in.
    const back = request.nextUrl.pathname === '/oauth/consent' ? request.nextUrl.pathname + request.nextUrl.search : null
    url.pathname = '/login'
    if (back) url.search = `?next=${encodeURIComponent(back)}`
    return NextResponse.redirect(url)
  }

  // Still on the starting password the office gave them: only the set-password page (and its action, which posts
  // to the same path) until they choose their own. Public proposal and RFI links stay open; sign-out talks to Supabase
  // directly. This reads the token, so a flag set after it was issued shows here on its next refresh, while
  // lib/auth (which asks the auth server) refuses them at once. Direct database calls with their token are not
  // blocked: row-level security does not read this flag (that would need a migration).
  if (
    user?.app_metadata?.must_change_password &&
    request.nextUrl.pathname !== '/auth/set-password' &&
    !request.nextUrl.pathname.startsWith('/p/') &&
    !request.nextUrl.pathname.startsWith('/r/')
  ) {
    const url = request.nextUrl.clone()
    url.pathname = '/auth/set-password'
    url.search = ''
    const redirect = NextResponse.redirect(url)
    supabaseResponse.cookies.getAll().forEach((cookie) => redirect.cookies.set(cookie)) // keep a refreshed session
    return redirect
  }

  // IMPORTANT: You *must* return the supabaseResponse object as it is. If you're
  // creating a new response object with NextResponse.next() make sure to:
  // 1. Pass the request in it, like so:
  //    const myNewResponse = NextResponse.next({ request })
  // 2. Copy over the cookies, like so:
  //    myNewResponse.cookies.setAll(supabaseResponse.cookies.getAll())
  // 3. Change the myNewResponse object to fit your needs, but avoid changing
  //    the cookies!
  // 4. Finally:
  //    return myNewResponse
  // If this is not done, you may be causing the browser and server to go out
  // of sync and terminate the user's session prematurely!

  return supabaseResponse
}
