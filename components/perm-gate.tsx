import { NoAccess } from '@/components/settings/no-access'
import { PageHead, StudioPage } from '@/components/ui/studio-page'
import { getSessionRole } from '@/lib/auth'
import { pageAllowed } from '@/lib/shell'

/** A page a permission switches off (lib/shell NAV_GATES): the page, or a plain no-access state. The database refuses
 *  the data anyway; this keeps the screen from half-loading. */
export async function PermGate({ href, title, children }: { href: string; title: string; children: React.ReactNode }) {
  const session = await getSessionRole()
  if (session && pageAllowed(href, session.perms)) return <>{children}</>
  return (
    <StudioPage>
      <PageHead title={title} />
      <NoAccess what={title} />
    </StudioPage>
  )
}
