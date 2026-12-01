import { redirect } from 'next/navigation'
import { FieldHeader } from '@/components/field/field-header'
import { Nav } from '@/components/nav'
import { Providers } from '@/components/providers'
import { TechChrome } from '@/components/tech/ui/app-shell'
import { getSessionRole } from '@/lib/auth'

// The Field guide: every signed-in role reads it, under that role's own header, phone first.
export default async function GuideLayout({ children }: { children: React.ReactNode }) {
  const session = await getSessionRole()
  if (!session) redirect('/login')
  if (!session.role) redirect('/no-access')
  return (
    <Providers userId={session.userId}>
      {session.role === 'office' ? (
        <div className="flex min-h-screen flex-col lg:flex-row">
          <Nav />
          <main data-phone className="mx-auto w-full max-w-2xl flex-1 p-3 pb-6 text-base sm:p-4 lg:p-6">{children}</main>
        </div>
      ) : (
        <>
          {session.role === 'supervisor' ? <FieldHeader /> : <TechChrome />}
          <main data-phone className="mx-auto w-full max-w-2xl p-3 pb-24 text-base sm:p-4 lg:pb-6">{children}</main>
        </>
      )}
    </Providers>
  )
}
