import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import ItemsPage from './page'

const h = vi.hoisted(() => ({
  invalidated: [] as unknown[][],
  options: null as null | { mutationFn: (e: unknown) => Promise<void> },
  perFoot: vi.fn(async () => {}),
}))
vi.mock('@tanstack/react-query', () => ({
  useQuery: () => ({ data: undefined, isLoading: true, isError: false }),
  useQueryClient: () => ({ invalidateQueries: ({ queryKey }: { queryKey: unknown[] }) => h.invalidated.push(queryKey) }),
  useMutation: () => ({ mutate: () => {}, isPending: false }),
}))
vi.mock('@/lib/optimistic', () => ({
  useOptimisticData: () => [],
  optimisticMutationOptions: (o: typeof h.options) => (h.options = o),
}))
vi.mock('@/lib/paging', async (orig) => ({ ...(await orig<object>()), updateInChunks: async () => {} }))
vi.mock('@/lib/package-feet', async (orig) => ({ ...(await orig<object>()), pricesToPerFoot: h.perFoot }))
vi.mock('@/lib/supabase/client', () => ({ createClient: () => ({ from: () => ({}) }) }))
vi.mock('next/navigation', () => ({ usePathname: () => '/library/items', useRouter: () => ({ replace: () => {} }) }))
vi.mock('@/components/data-grid', () => ({ DataGrid: () => null }))

const params = Object.assign(Promise.resolve({}), { status: 'fulfilled', value: {} })

describe('items grid saves', () => {
  beforeEach(() => {
    h.invalidated = []; h.perFoot.mockClear()
    try { renderToStaticMarkup(<ItemsPage searchParams={params} />) } catch { /* only the mutation options are needed */ }
  })

  it('a new vendor reloads the items, whose cost the database moved to that vendor\'s price', async () => {
    await h.options!.mutationFn({ ids: ['i1'], patch: { supplier_id: 'B' } })
    expect(h.invalidated).toContainEqual(['items'])
  })

  it('Switch to per foot also converts the item\'s other vendor prices and special costs', async () => {
    await h.options!.mutationFn({ ids: ['i1'], patch: { measure: 'length', unit: 'ft', package_feet: 1000, unit_cost_cents: 25 } })
    expect(h.perFoot).toHaveBeenCalledWith(expect.anything(), 'i1', 1000)
    await h.options!.mutationFn({ ids: ['i1'], patch: { name: 'x' } })
    expect(h.perFoot).toHaveBeenCalledTimes(1)
  })
})

describe('Switch to per foot permission', () => {
  it('is turned off for someone who cannot change vendor prices (Send POs)', async () => {
    const { PermsProvider } = await import('@/components/perms')
    const html = renderToStaticMarkup(<PermsProvider perms={['money.costs']}><ItemsPage searchParams={params} /></PermsProvider>)
    const button = html.match(/<button[^>]*>Switch to per foot<\/button>/)?.[0] ?? ''
    expect(button).toContain('disabled')
    expect(button).toContain('Send POs')
  })
})
