'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { createClient } from '@/lib/supabase/client'

// The session lives in cookies, so the browser client decides; Supabase answers with where to send the person next.
export function ConsentButtons({ authorizationId }: { authorizationId: string }) {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function decide(allow: boolean) {
    setPending(true)
    setError(null)
    const oauth = createClient().auth.oauth
    const { data, error } = allow
      ? await oauth.approveAuthorization(authorizationId, { skipBrowserRedirect: true })
      : await oauth.denyAuthorization(authorizationId, { skipBrowserRedirect: true })
    if (error || !data) {
      setError(error?.message ?? 'Something went wrong. Try again from your AI app.')
      setPending(false)
      return
    }
    window.location.href = data.redirect_url
  }

  return (
    <>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <Button onClick={() => decide(true)} disabled={pending} className="flex-1">
          Allow
        </Button>
        <Button variant="outline" onClick={() => decide(false)} disabled={pending} className="flex-1">
          Deny
        </Button>
      </div>
    </>
  )
}
