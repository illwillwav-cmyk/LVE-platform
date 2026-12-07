import { redirect } from 'next/navigation'
import { FieldHeader } from '@/components/field/field-header'
import { Providers } from '@/components/providers'
import { OfflineBanner } from '@/components/tech/offline-banner'
import { getSessionRole, homeFor } from '@/lib/auth'
import { fieldScope } from '@/lib/mode'
import { currentViewAs, screenPerms } from '@/lib/view-as'

// The supervisor's field app (office users may use it too, in field mode): phone first.
export default async function FieldLayout({ children }: { children: React.ReactNode }) {
  const session = await getSessionRole()
  if (!session) redirect('/login')
  if (session.role !== 'office' && homeFor(session.role) !== '/field') redirect(homeFor(session.role))
  // View as a tech belongs in the tech app; View as a supervisor is these screens, read only, without office extras.
  const viewAs = await currentViewAs()
  if (viewAs?.role === 'tech') redirect('/my')
  return (
    <Providers userId={session.userId} viewAs={viewAs} phoneBar office={fieldScope(session.role, viewAs?.id ?? null) === 'all'} {...await screenPerms(session, viewAs)}>
      <FieldHeader isOffice={session.role === 'office'} viewingAs={!!viewAs} />
      <div className="min-h-[calc(100dvh-3.5rem)] bg-page">
        <main data-phone className="mx-auto w-full max-w-3xl p-3 pb-28 text-base sm:p-4 sm:pb-28 lg:pb-6">
          <OfflineBanner />
          {children}
        </main>
      </div>
    </Providers>
  )
}
