'use client'

import {
  hashKey,
  useQueryClient,
  type MutationCache,
  type MutationKey,
  type QueryClient,
  type QueryKey,
  type UseMutationOptions,
} from '@tanstack/react-query'
import { useMemo, useSyncExternalStore } from 'react'
import { toast } from 'sonner'

// The cache holds what the server confirmed; the screen shows that plus every unsaved edit.
export function applyPending<TData, TVars>(
  data: TData,
  pending: TVars[],
  apply: (d: TData, v: TVars) => TData,
): TData {
  return pending.reduce(apply, data)
}

export function optimisticMutationOptions<TData, TVars>(o: {
  queryClient: QueryClient
  queryKey: QueryKey
  mutationKey: MutationKey
  // Must be idempotent: on success it is folded into the cache while the edit may still count as pending.
  apply: (d: TData, v: TVars) => TData
  mutationFn: (v: TVars) => Promise<unknown>
  errorMessage: (v: TVars, error: Error) => string
  // True: cancel a fetch of queryKey already in flight before folding v in, or it lands afterwards with data from
  // before the save and wipes the edit off the screen until the next refetch.
  cancelFetchOnSuccess?: (v: TVars) => boolean
}): UseMutationOptions<unknown, Error, TVars> {
  return {
    mutationKey: o.mutationKey,
    // One scope per screen: saves run one at a time, in the order the edits were made.
    scope: { id: JSON.stringify(o.mutationKey) },
    mutationFn: o.mutationFn,
    onSuccess: async (_data, vars) => {
      if (o.cancelFetchOnSuccess?.(vars)) await o.queryClient.cancelQueries({ queryKey: o.queryKey })
      o.queryClient.setQueryData<TData>(o.queryKey, (d) => (d === undefined ? d : o.apply(d, vars)))
    },
    // A failed edit just stops being pending, so it drops off the screen; nothing is refetched.
    onError: (error, vars) => {
      toast.error(o.errorMessage(vars, error))
    },
  }
}

// What the screen shows, read at the moment of asking: for an edit that must build on every edit before it,
// however fast they come (a render's own copy can be older).
export function readOptimistic<TData, TVars>(
  queryClient: QueryClient,
  queryKey: QueryKey,
  mutationKey: MutationKey,
  apply: (d: TData, v: TVars) => TData,
): TData | undefined {
  const data = queryClient.getQueryData<TData>(queryKey)
  return data === undefined ? undefined : applyPending(data, pendingReader<TVars>(queryClient.getMutationCache(), mutationKey)(), apply)
}

// The unsaved edits of one screen, oldest first; the same array while nothing changed, as useSyncExternalStore requires.
function pendingReader<TVars>(mutationCache: MutationCache, mutationKey: MutationKey) {
  let last: TVars[] = []
  return () => {
    const next = mutationCache.findAll({ mutationKey, status: 'pending' }).map((m) => m.state.variables as TVars)
    if (next.length !== last.length || next.some((v, i) => v !== last[i])) last = next
    return last
  }
}

export function useOptimisticData<TData, TVars>(
  queryKey: QueryKey,
  mutationKey: MutationKey,
  apply: (d: TData, v: TVars) => TData,
): TData | undefined {
  // Reads the cache only; the screen's own useQuery does the fetching.
  const queryClient = useQueryClient()
  const read = () => queryClient.getQueryData<TData>(queryKey)
  // Only this query's own events: the cache announces a new query while the component creating it renders, and
  // hearing that here would update this component in the middle of a child's render.
  const hash = hashKey(queryKey)
  const data = useSyncExternalStore(
    (cb) => queryClient.getQueryCache().subscribe((e) => { if (e.query.queryHash === hash) cb() }), read, read)
  // Read straight from the mutation cache, in the same event as the edit. (useMutationState hears of an edit one
  // timer tick late: for that tick a ticked switch was drawn unticked again, and a second edit made inside it was
  // built on values without the first.)
  const mutationCache = queryClient.getMutationCache()
  const mutationHash = hashKey(mutationKey)
  const readPending = useMemo(() => pendingReader<TVars>(mutationCache, JSON.parse(mutationHash)), [mutationCache, mutationHash])
  const pending = useSyncExternalStore((cb) => mutationCache.subscribe(cb), readPending, readPending)
  return data === undefined ? undefined : applyPending(data, pending, apply)
}
