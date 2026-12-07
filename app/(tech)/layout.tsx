import { redirect } from 'next/navigation'
import { Providers } from '@/components/providers'
import { OfflineBanner } from '@/components/tech/offline-banner'
import { TechChrome } from '@/components/tech/ui/app-shell'
import { getSessionRole, homeFor } from '@/lib/auth'
import { currentViewAs, screenPerms } from '@/lib/view-as'

// The tech's own screens: phone first, three-column desktop from 1024 px, and no way into the office app.
// An office user gets in only while viewing as a tech (read only).
export default async function TechLayout({ children }: { children: React.ReactNode }) {
  const session = await getSessionRole()
  if (!session) redirect('/login')
  const viewAs = await currentViewAs()
  if (homeFor(session.role) !== '/my' && viewAs?.role !== 'tech') redirect(homeFor(session.role))
  return (
    <Providers userId={session.userId} viewAs={viewAs} phoneBar {...await screenPerms(session, viewAs)}>
      <TechChrome />
      <div className="min-h-[calc(100dvh-3.5rem)] bg-page">
        <main data-phone className="mx-auto w-full max-w-[1440px] px-4 pt-3 pb-28 sm:p-4 sm:pb-28 lg:pb-8">
          <OfflineBanner />
          {children}
        </main>
      </div>
    </Providers>
  )
}
