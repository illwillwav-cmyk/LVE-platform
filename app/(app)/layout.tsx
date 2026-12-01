import { redirect } from 'next/navigation'
import { Nav } from '@/components/nav'
import { Providers } from '@/components/providers'
import { getSessionRole, homeFor } from '@/lib/auth'

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const session = await getSessionRole()
  if (!session) redirect('/login')
  if (session.role !== 'office') redirect(homeFor(session.role))
  return (
    <Providers userId={session.userId}>
      <div className="flex min-h-screen flex-col lg:flex-row">
        <Nav />
        <main className="min-w-0 flex-1 p-3 pb-6 sm:p-4 lg:p-6">{children}</main>
      </div>
    </Providers>
  )
}
