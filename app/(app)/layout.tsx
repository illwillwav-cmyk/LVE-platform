import { redirect } from 'next/navigation'
import { Nav } from '@/components/nav'
import { Providers } from '@/components/providers'
import { getSessionRole, homeFor } from '@/lib/auth'
import { currentViewAs } from '@/lib/view-as'

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const session = await getSessionRole()
  if (!session) redirect('/login')
  if (session.role !== 'office') redirect(homeFor(session.role))
  // Viewing as someone (cookie still set): the office pages show the banner and Exit, and are read only like the rest.
  const viewAs = await currentViewAs()
  return (
    <Providers userId={session.userId} viewAs={viewAs} perms={[...session.perms]}>
      <div className="flex min-h-screen flex-col lg:grid lg:grid-cols-[auto_minmax(0,1fr)] lg:grid-rows-[48px_1fr]">
        <Nav />
        <main className="min-w-0 flex-1 p-3 pb-[calc(var(--office-bar,0px)+1.5rem)] sm:p-4 sm:pb-[calc(var(--office-bar,0px)+1rem)] lg:p-6">{children}</main>
      </div>
    </Providers>
  )
}
