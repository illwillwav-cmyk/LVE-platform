import { ViewOnly } from '@/components/settings/view-only'
import { getSessionRole, requireOffice } from '@/lib/auth'
import { CompanyTab } from '../company-tab'

export default async function CompanySettings() {
  await requireOffice()
  const can = !!(await getSessionRole())?.perms.has('settings.edit')
  return (
    <ViewOnly can={can}>
      <CompanyTab section="company" />
    </ViewOnly>
  )
}
