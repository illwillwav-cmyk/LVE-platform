import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MutationObserver, QueryClient, QueryObserver } from '@tanstack/react-query'
import { toast } from 'sonner'
import { applyPending, optimisticMutationOptions } from './optimistic'

vi.mock('sonner', () => ({ toast: { error: vi.fn() } }))

type Doc = { a: number; b: number }
type Vars = Partial<Doc>
const key = ['doc']
const apply = (d: Doc, v: Vars): Doc => ({ ...d, ...v })

let queryClient: QueryClient

function mutate(vars: Vars, mutationFn: (v: Vars) => Promise<unknown>, cancelFetchOnSuccess?: (v: Vars) => boolean) {
  const options = optimisticMutationOptions<Doc, Vars>({
    cancelFetchOnSuccess,
    queryClient,
    queryKey: key,
    mutationKey: ['doc', 'edit'],
    apply,
    mutationFn,
    errorMessage: (v) => `Could not save ${Object.keys(v).join(', ')}`,
  })
  return new MutationObserver(queryClient, options).mutate(vars).catch(() => {})
}

function view() {
  const pending = queryClient
    .getMutationCache()
    .findAll({ mutationKey: ['doc', 'edit'], status: 'pending' })
    .map((m) => m.state.variables as Vars)
  return applyPending(queryClient.getQueryData<Doc>(key)!, pending, apply)
}

beforeEach(() => {
  vi.clearAllMocks()
  queryClient = new QueryClient()
  queryClient.setQueryData(key, { a: 1, b: 1 })
})

describe('optimistic edits', () => {
  it('shows an edit before the save resolves', () => {
    mutate({ a: 2 }, () => new Promise(() => {}))
    expect(view()).toEqual({ a: 2, b: 1 })
    expect(queryClient.getQueryData(key)).toEqual({ a: 1, b: 1 })
  })

  it('folds a successful edit into the cache', async () => {
    await mutate({ a: 2 }, async () => {})
    expect(queryClient.getQueryData(key)).toEqual({ a: 2, b: 1 })
    expect(view()).toEqual({ a: 2, b: 1 })
  })

  it('undoes a failed edit and shows the message', async () => {
    await mutate({ a: 2 }, async () => {
      throw new Error('boom')
    })
    expect(view()).toEqual({ a: 1, b: 1 })
    expect(toast.error).toHaveBeenCalledWith('Could not save a')
  })

  it('keeps a later edit when an earlier one fails', async () => {
    const first = mutate({ a: 2 }, async () => {
      throw new Error('boom')
    })
    const second = mutate({ b: 5 }, async () => {})
    expect(view()).toEqual({ a: 2, b: 5 })
    await Promise.all([first, second])
    expect(view()).toEqual({ a: 1, b: 5 })
    expect(queryClient.getQueryData(key)).toEqual({ a: 1, b: 5 })
    expect(toast.error).toHaveBeenCalledTimes(1)
  })

  it('saves edits one at a time, in the order made', async () => {
    const calls: number[] = []
    let running = 0
    let maxConcurrent = 0
    const save = async (v: Vars) => {
      running++
      maxConcurrent = Math.max(maxConcurrent, running)
      calls.push(v.a!)
      await new Promise((r) => setTimeout(r, 5))
      running--
    }
    await Promise.all([mutate({ a: 1 }, save), mutate({ a: 2 }, save), mutate({ a: 3 }, save)])
    expect(calls).toEqual([1, 2, 3])
    expect(maxConcurrent).toBe(1)
  })

  // A refetch that started before the save finished, answering with what the server had before the save.
  async function saveDuringRefetch(cancelFetchOnSuccess?: (v: Vars) => boolean) {
    let answer!: (d: Doc) => void
    const observer = new QueryObserver<Doc>(queryClient, { queryKey: key, queryFn: () => new Promise<Doc>((r) => { answer = r }) })
    const refetch = observer.refetch()
    await mutate({ b: 5 }, async () => {}, cancelFetchOnSuccess)
    answer({ a: 1, b: 1 })
    await refetch
    await new Promise((r) => setTimeout(r, 0))
  }

  it('a refetch already in flight when a mark is saved cannot overwrite it', async () => {
    await saveDuringRefetch(() => true)
    expect(queryClient.getQueryData(key)).toEqual({ a: 1, b: 5 })
  })

  it('without the option a save leaves a fetch in flight alone', async () => { // the library and settings screens
    await saveDuringRefetch()
    expect(queryClient.getQueryData(key)).toEqual({ a: 1, b: 1 })
  })
})
