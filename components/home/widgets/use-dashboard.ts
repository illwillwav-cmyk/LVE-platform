import { useQuery } from '@tanstack/react-query'
import { dashboardKey, fetchDashboard } from '@/lib/dashboard'
import { createClient } from '@/lib/supabase/client'

// Labor, Hours by tech, Money summary and Margins share one read; it is heavy, so every two minutes is enough.
export const useDashboard = () =>
  useQuery({ queryKey: dashboardKey, queryFn: () => fetchDashboard(createClient(), new Date()), refetchInterval: 120_000, staleTime: 120_000 })
