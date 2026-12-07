import { useQuery } from '@tanstack/react-query'
import { fetchOfficeHome, officeHomeKey, type OfficeHomeInput } from '@/lib/home'
import { createClient } from '@/lib/supabase/client'

// Waiting on you, This week and Crews on site share one read of Home's tables. Every two minutes is enough: Mark ordered and the
// job screens invalidate it, and TanStack stops polling while the tab is hidden (refetchIntervalInBackground is off).
export const useOfficeHome = <T>(select: (d: OfficeHomeInput) => T) =>
  useQuery({ queryKey: officeHomeKey, queryFn: () => fetchOfficeHome(createClient()), refetchInterval: 120_000, select })
