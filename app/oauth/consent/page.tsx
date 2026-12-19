import { getSessionRole } from '@/lib/auth'
import { redirectLabel } from '@/lib/safe-next'
import { createClient } from '@/lib/supabase/server'
import { ConsentButtons } from './consent-buttons'

function Card({ children }: { children: React.ReactNode }) {
  return (
    <main className="flex flex-1 items-center justify-center p-4">
      <div className="flex w-full max-w-sm flex-col gap-4">
        {/* eslint-disable-next-line @next/next/no-img-element -- a plain image keeps the page free of loaders */}
        <img src="/logo.png" alt="Acme Low Voltage" className="mb-2 w-full" />
        {children}
      </div>
    </main>
  )
}

export default async function ConsentPage({ searchParams }: { searchParams: Promise<{ authorization_id?: string }> }) {
  const id = (await searchParams).authorization_id
  if (!id) return <Card><p role="alert" className="text-sm text-destructive">This link is missing its request. Start again from your AI app.</p></Card>

  const supabase = await createClient()
  // getSessionRole is null for a signed-out, banned or must-change-password person; only office may connect an app.
  const session = await getSessionRole()
  if (session?.role !== 'office') {
    await supabase.auth.oauth.denyAuthorization(id, { skipBrowserRedirect: true })
    return <Card><p role="alert" className="text-sm">Only the office can connect AI apps to LVE.</p></Card>
  }

  const { data, error } = await supabase.auth.oauth.getAuthorizationDetails(id)
  if (error || !data) return <Card><p role="alert" className="text-sm text-destructive">This request has expired. Start again from your AI app.</p></Card>
  // Already agreed to before: Supabase hands back where to go, so there is nothing to ask.
  if (!('authorization_id' in data)) {
    return <Card><p className="text-sm">Already connected. <a className="underline" href={data.redirect_url}>Continue</a></p></Card>
  }

  return (
    <Card>
      <h1 className="text-xl font-semibold">Connect {data.client.name} to LVE?</h1>
      <p className="text-sm">Redirects to {redirectLabel(data.redirect_uri)}</p>
      <p className="text-sm text-muted-foreground">It will act as you in LVE: it can see and change what you can.</p>
      <ConsentButtons authorizationId={data.authorization_id} />
    </Card>
  )
}
