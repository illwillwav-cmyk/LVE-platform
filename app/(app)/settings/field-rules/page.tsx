import { FieldRulesForm } from '@/components/settings/field-rules'
import { ViewOnly } from '@/components/settings/view-only'
import { getSessionRole, requireOffice } from '@/lib/auth'

export default async function FieldRulesSettings() {
  await requireOffice()
  return <ViewOnly can={!!(await getSessionRole())?.perms.has('settings.edit')}><FieldRulesForm /></ViewOnly>
}
