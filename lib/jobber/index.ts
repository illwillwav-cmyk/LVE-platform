import { createAdminClient } from '@/lib/supabase/admin'
import type { JobberClient } from './client'
import { createFakeJobberClient } from './fake'
import { createLiveJobberClient } from './live'
import { createTokenManager, supabaseTokenStore } from './tokens'

export const isJobberFake = () => process.env.JOBBER_FAKE === '1'

export function getJobberTokens() {
  return createTokenManager(supabaseTokenStore(createAdminClient()), fetch)
}

export function getJobberClient(): JobberClient {
  if (isJobberFake()) return createFakeJobberClient()
  return createLiveJobberClient(getJobberTokens().getAccessToken)
}
