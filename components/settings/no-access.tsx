import { Lock } from 'lucide-react'
import { EmptyState, StudioCard } from '@/components/ui/studio-page'
import { managerNames } from '@/lib/settings-server'

/** A page the person can't use: says so and who to ask (the people who can manage people). */
export async function NoAccess({ what }: { what: string }) {
  const names = await managerNames()
  return (
    <StudioCard title={what}>
      <EmptyState icon={<Lock />}>You don&apos;t have access to {what}. Ask {names.length ? names.join(' or ') : 'someone who can manage people'}.</EmptyState>
    </StudioCard>
  )
}
