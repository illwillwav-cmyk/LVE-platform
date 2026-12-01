import { redirect } from 'next/navigation'
import { FromSource } from '@/components/guide/field-queue'
import { getSessionRole } from '@/lib/auth'
import { NewGuide } from './new-guide'

// ?from=<kind>:<id> starts the guide from something the field reported: the office and supervisors only (only they can
// mark it used), so anyone else is sent to a blank guide before anything is saved.
export default async function NewGuidePage({ searchParams }: { searchParams: Promise<{ from?: string; add?: string }> }) {
  const [{ from, add }, session] = await Promise.all([searchParams, getSessionRole()])
  if (!from) return <NewGuide />
  if (session?.role !== 'office' && session?.role !== 'supervisor') redirect('/guides/new')
  return <FromSource from={from} add={add === '1'} />
}
