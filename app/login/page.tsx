'use client'

import { useRouter } from 'next/navigation'
import { use, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { safeNext } from '@/lib/safe-next'
import { createClient } from '@/lib/supabase/client'

// /auth/confirm sends a failed invite or reset link here with ?error=invite.
const LINK_FAILED = 'That link has expired or was already used. Ask the office to reset your password.'

export default function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string; next?: string | string[] }> }) {
  const router = useRouter()
  const params = use(searchParams)
  const next = safeNext(params.next)
  const [error, setError] = useState<string | null>(params.error === 'invite' ? LINK_FAILED : null)
  const [pending, setPending] = useState(false)

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setPending(true)
    setError(null)
    const { error } = await createClient().auth.signInWithPassword({
      email: String(form.get('email')),
      password: String(form.get('password')),
    })
    if (error) {
      setError(error.message)
      setPending(false)
      return
    }
    router.replace(next ?? '/')
  }

  return (
    <main className="flex flex-1 items-center justify-center p-4">
      <form onSubmit={onSubmit} className="flex w-full max-w-sm flex-col gap-4">
        {/* eslint-disable-next-line @next/next/no-img-element -- a plain image keeps the page free of loaders */}
        <img src="/logo.png" alt="LVE" className="mb-2 w-full" />
        <h1 className="text-xl font-semibold">Sign in</h1>
        <div className="flex flex-col gap-2">
          <Label htmlFor="email">Email</Label>
          <Input id="email" name="email" type="email" autoComplete="email" required />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="password">Password</Label>
          <Input id="password" name="password" type="password" autoComplete="current-password" required />
        </div>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <Button type="submit" disabled={pending}>
          {pending ? 'Signing in…' : 'Sign in'}
        </Button>
        <p className="text-sm text-muted-foreground">Forgot your password? Ask the office to reset it.</p>
      </form>
    </main>
  )
}
