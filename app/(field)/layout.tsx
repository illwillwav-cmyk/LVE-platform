import { redirect } from 'next/navigation'
import { FieldHeader } from '@/components/field/field-header'
import { Providers } from '@/components/providers'
import { OfflineBanner } from '@/components/tech/offline-banner'
import { getSessionRole, homeFor } from '@/lib/auth'

// The supervisor's field app: phone first, and no way into the office app.
export default async function FieldLayout({ children }: { children: React.ReactNode }) {
  const session = await getSessionRole()
  if (!session) redirect('/login')
  if (homeFor(session.role) !== '/field') redirect(homeFor(session.role))
  return (
    <Providers userId={session.userId}>
      <FieldHeader />
      <main data-phone className="mx-auto w-full max-w-3xl p-3 pb-24 text-base sm:p-4 lg:pb-6">
        <OfflineBanner />
        {children}
      </main>
    </Providers>
  )
}
