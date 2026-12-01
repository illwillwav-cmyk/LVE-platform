import { GuideEditor } from '@/components/guide/guide-editor'
import { getSessionRole } from '@/lib/auth'

// The layout has already sent anyone without a session or a role away.
export default async function EditGuidePage({ params }: { params: Promise<{ revisionId: string }> }) {
  const [{ revisionId }, session] = await Promise.all([params, getSessionRole()])
  return <GuideEditor revisionId={revisionId} userId={session!.userId} lead={session!.role === 'office' || session!.role === 'supervisor'} />
}
