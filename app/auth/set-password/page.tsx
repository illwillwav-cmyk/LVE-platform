'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { dropPushSubscription } from '@/lib/push-client'
import { createClient } from '@/lib/supabase/client'
import { lockVault } from '@/lib/vault'
import { choosePassword } from './actions'

export default function SetPasswordPage() {
  const router = useRouter()
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const password = String(form.get('password'))
    if (password !== String(form.get('confirm'))) return setError('The two passwords do not match.')
    setPending(true)
    setError(null)
    const result = await choosePassword(password)
    if (!result.ok) {
      setError(result.message)
      setPending(false)
      return
    }
    // A fresh token without the starting-password flag, or the proxy sends them straight back here.
    const { error: refreshError } = await createClient().auth.refreshSession()
    if (refreshError) {
      setError('Your password is saved. Sign out, then sign in with your new password.')
      setPending(false)
      return
    }
    router.replace('/')
  }

  async function signOut() {
    await lockVault()
    await dropPushSubscription()
    await createClient().auth.signOut({ scope: 'local' })
    router.replace('/login')
  }

  return (
    <main className="flex flex-1 items-center justify-center p-4">
      <form onSubmit={onSubmit} className="flex w-full max-w-sm flex-col gap-4">
        <h1 className="text-xl font-semibold">Choose your password</h1>
        <p className="text-sm text-muted-foreground">Your starting password only works once.</p>
        <div className="flex flex-col gap-2">
          <Label htmlFor="password">New password (at least 10 characters)</Label>
          <Input id="password" name="password" type="password" autoComplete="new-password" minLength={10} required />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="confirm">Type it again</Label>
          <Input id="confirm" name="confirm" type="password" autoComplete="new-password" minLength={10} required />
        </div>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <Button type="submit" disabled={pending}>
          {pending ? 'Saving…' : 'Save password'}
        </Button>
        <Button type="button" variant="link" className="self-start px-0" disabled={pending} onClick={signOut}>
          Sign out
        </Button>
      </form>
    </main>
  )
}
