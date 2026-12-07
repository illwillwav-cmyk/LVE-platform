import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { readMode } from '@/lib/mode'
import { OfficeHome } from './office-home'

// Only "/" bounces an office user in field mode to the field app; deep links like /jobs/<id> open as normal.
// The (app) layout lets only office users in, so no session lookup here (the field layout re-checks the role).
export default async function Page() {
  if (readMode(await cookies()) === 'field') redirect('/field')
  return <OfficeHome />
}
