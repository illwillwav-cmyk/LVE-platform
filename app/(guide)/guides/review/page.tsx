import { redirect } from 'next/navigation'
import { OpenReviews } from '@/components/guide/review-list'
import { ReviewQueue } from '@/components/guide/review-panel'
import { getSessionRole } from '@/lib/auth'

// Approvals: the office and supervisors only; anyone else goes back to the library.
export default async function ReviewPage() {
  const session = await getSessionRole()
  if (session?.role !== 'office' && session?.role !== 'supervisor') redirect('/guides')
  return (
    <div className="flex flex-col gap-3 text-base">
      <h1 className="text-xl font-semibold">Waiting for approval</h1>
      <ReviewQueue />
      <h2 className="mt-6 text-xl font-semibold">Review requests</h2>
      <OpenReviews />
    </div>
  )
}
