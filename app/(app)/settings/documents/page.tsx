import { ViewOnly } from '@/components/settings/view-only'
import { StudioCard } from '@/components/ui/studio-page'
import { getSessionRole, requireOffice } from '@/lib/auth'
import { CompanyTab } from '../company-tab'
import { RfiTemplatesTab } from '../rfi-templates-tab'

export default async function DocumentsSettings() {
  await requireOffice()
  return (
    <ViewOnly can={!!(await getSessionRole())?.perms.has('settings.edit')}>
      <StudioCard title="RFI templates" className="max-w-3xl"><RfiTemplatesTab /></StudioCard>
      <CompanyTab section="documents" />
    </ViewOnly>
  )
}
