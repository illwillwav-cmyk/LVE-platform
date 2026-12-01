import { redirect } from 'next/navigation'
import { Providers } from '@/components/providers'
import { OfflineBanner } from '@/components/tech/offline-banner'
import { TechChrome } from '@/components/tech/ui/app-shell'
import { getSessionRole, homeFor } from '@/lib/auth'

// The tech's own screens: phone first, three-column desktop from 1024 px, and no way into the office app.
export default async function TechLayout({ children }: { children: React.ReactNode }) {
  const session = await getSessionRole()
  if (!session) redirect('/login')
  if (homeFor(session.role) !== '/my') redirect(homeFor(session.role))
  return (
    <Providers userId={session.userId}>
      <TechChrome />
      <div className="min-h-[calc(100dvh-3.5rem)] bg-neutral-100/80">
        <main className="mx-auto w-full max-w-[1440px] p-3 pb-28 sm:p-4 lg:pb-8">
          <OfflineBanner />
          {children}
        </main>
      </div>
    </Providers>
  )
}
