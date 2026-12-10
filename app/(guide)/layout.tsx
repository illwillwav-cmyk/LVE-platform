import { redirect } from 'next/navigation'
import { FieldHeader } from '@/components/field/field-header'
import { Nav } from '@/components/nav'
import { Providers } from '@/components/providers'
import { TechChrome } from '@/components/tech/ui/app-shell'
import { getSessionRole } from '@/lib/auth'
import { currentViewAs, screenPerms } from '@/lib/view-as'

// The Field guide: every signed-in role reads it, under that role's own header, phone first.
export default async function GuideLayout({ children }: { children: React.ReactNode }) {
  const session = await getSessionRole()
  if (!session) redirect('/login')
  if (!session.role) redirect('/no-access')
  // An office user viewing as someone reaches the guide from the field or tech screens: the banner and read only follow.
  const viewAs = await currentViewAs()
  return (
    <Providers userId={session.userId} viewAs={viewAs} phoneBar={session.role !== 'office'} {...await screenPerms(session, viewAs)}>
      {session.role === 'office' ? (
        <div className="flex min-h-screen flex-col lg:grid lg:grid-cols-[auto_minmax(0,1fr)] lg:grid-rows-[48px_1fr]">
          <Nav />
          <main data-phone className="mx-auto w-full max-w-2xl flex-1 p-3 pb-[calc(var(--office-bar,0px)+1.5rem)] text-base sm:p-4 sm:pb-[calc(var(--office-bar,0px)+1rem)] lg:p-6">{children}</main>
        </div>
      ) : (
        <>
          {session.role === 'supervisor' ? <FieldHeader /> : <TechChrome />}
          <main data-phone className="mx-auto w-full max-w-2xl p-3 pb-28 text-base sm:p-4 sm:pb-28 lg:pb-6">{children}</main>
        </>
      )}
    </Providers>
  )
}
