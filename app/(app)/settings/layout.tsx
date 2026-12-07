import { SettingsShell } from '@/components/settings/shell'
import { StudioPage } from '@/components/ui/studio-page'
import { getSessionRole } from '@/lib/auth'
import { currentViewAs } from '@/lib/view-as'

// Nested sections with one rail (spec section 2). The (app) layout already sent anyone but the office elsewhere.
// People and Roles show only with Manage people, and never while viewing as someone (View as is read only).
export default async function SettingsLayout({ children }: { children: React.ReactNode }) {
  const [session, viewAs] = await Promise.all([getSessionRole(), currentViewAs()])
  return (
    <StudioPage>
      <SettingsShell canManage={!!session?.perms.has('people.manage') && !viewAs}>{children}</SettingsShell>
    </StudioPage>
  )
}
