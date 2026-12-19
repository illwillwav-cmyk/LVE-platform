import { ConnectedApps } from '@/components/settings/connected-apps'
import { ViewOnly } from '@/components/settings/view-only'
import { CARD_BODY, StudioCard } from '@/components/ui/studio-page'
import { getSessionRole, requireOffice } from '@/lib/auth'
import { emailConfigured } from '@/lib/email-server'
import { EmailCard } from '../company-tab'
import { JobberTab } from '../jobber-tab'

export default async function IntegrationsSettings() {
  await requireOffice()
  return (
    <>
      <ViewOnly can={!!(await getSessionRole())?.perms.has('settings.edit')}>
        <JobberTab />
      </ViewOnly>
      <ConnectedApps mcpUrl={`${process.env.NEXT_PUBLIC_SITE_URL}/api/mcp`} />
      <EmailCard emailReady={emailConfigured()} />
      <StudioCard title="Microsoft 365">
        <p className={`${CARD_BODY} text-sm text-ink2 max-sm:text-base`}>
          Not connected yet: Sign in with Microsoft, sending from your mailbox, replies into the job.
        </p>
      </StudioCard>
    </>
  )
}
