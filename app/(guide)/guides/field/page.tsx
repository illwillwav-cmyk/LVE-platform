import { redirect } from 'next/navigation'
import { FieldQueue } from '@/components/guide/field-queue'
import { Recurring } from '@/components/guide/recurring'
import { OpenReviews } from '@/components/guide/review-list'
import { ReviewQueue } from '@/components/guide/review-panel'
import { StepPhotoQueue } from '@/components/guide/step-photos'
import { getSessionRole } from '@/lib/auth'

// From the field: what the crew learns, for the office and supervisors only; anyone else goes back to the library.
export default async function FieldPage() {
  const session = await getSessionRole()
  if (session?.role !== 'office' && session?.role !== 'supervisor') redirect('/guides')
  return (
    <div className="flex flex-col gap-6 text-base">
      <h1 className="text-xl font-semibold">From the field</h1>
      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">Waiting for approval</h2>
        <ReviewQueue />
      </section>
      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">Step photos</h2>
        <StepPhotoQueue />
      </section>
      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">Review requests</h2>
        <OpenReviews />
      </section>
      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">From the crew</h2>
        <FieldQueue />
      </section>
      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">Recurring problems</h2>
        <Recurring />
      </section>
    </div>
  )
}
