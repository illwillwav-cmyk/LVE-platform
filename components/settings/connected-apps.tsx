'use client'

import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { CARD_BODY, CARD_ROW, CARD_ROWS, StudioCard } from '@/components/ui/studio-page'
import { createClient } from '@/lib/supabase/client'

type Grant = { client: { id: string; name: string }; granted_at: string }

/** The AI apps this person has connected (their own grants only), each with a Disconnect. */
export function ConnectedApps({ mcpUrl }: { mcpUrl: string }) {
  const [grants, setGrants] = useState<Grant[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    createClient().auth.oauth.listGrants().then(({ data, error }) => {
      if (error) setError(error.message)
      setGrants(data ?? [])
    })
  }, [])

  async function disconnect(clientId: string) {
    const { error } = await createClient().auth.oauth.revokeGrant({ clientId })
    if (error) return setError(error.message)
    setGrants((g) => g?.filter((x) => x.client.id !== clientId) ?? [])
  }

  return (
    <StudioCard title="Connected AI apps">
      <p className={`${CARD_BODY} text-sm text-ink2 max-sm:text-base`}>
        Claude, ChatGPT and other AI apps you connect to LVE. They act as you.
      </p>
      {error && <p role="alert" className={`${CARD_BODY} text-sm text-destructive`}>{error}</p>}
      {grants && grants.length > 0 ? (
        <ul className={CARD_ROWS}>
          {grants.map((g) => (
            <li key={g.client.id} className={CARD_ROW}>
              <span className="min-w-0 flex-1 truncate text-sm">{g.client.name}</span>
              <Button variant="outline" size="sm" onClick={() => disconnect(g.client.id)}>Disconnect</Button>
            </li>
          ))}
        </ul>
      ) : (
        grants && (
          <div className={`${CARD_BODY} text-sm text-ink2 max-sm:text-base`}>
            <p>None connected.</p>
            <p>Connect from your AI app with {mcpUrl}</p>
          </div>
        )
      )}
    </StudioCard>
  )
}
