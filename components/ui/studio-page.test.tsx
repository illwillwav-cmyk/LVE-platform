import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { CELL_SUB, CHIP_BAR, CHIP_FILTER, EmptyState, PageHead, StudioCard, StudioPage, TBL_HEAD } from '@/components/ui/studio-page'
import { ROW_EDGE } from '@/components/ui/status-chip'
import { Bar } from '@/components/ui/bar'
import { Ring } from '@/components/ui/ring'

it('PageHead renders one h1, the eyebrow and the actions', () => {
  const html = renderToStaticMarkup(<StudioPage><PageHead eyebrow="Friday" title="Jobs" actions={<a href="/x">New job</a>} /></StudioPage>)
  expect(html.match(/<h1/g)).toHaveLength(1)
  expect(html).toContain('>Jobs</h1>')
  expect(html).toContain('Friday')
  expect(html).toContain('New job')
  expect(html).toContain('bg-page')
})

it('PageHead: the eyebrow is a bold uppercase label and the title is bold, as in the mockup', () => {
  const html = renderToStaticMarkup(<PageHead eyebrow="Active work" title="Jobs" />)
  expect(html).toMatch(/class="[^"]*font-semibold[^"]*tracking-\[\.06em\][^"]*uppercase[^"]*">Active work</)
  expect(html).toMatch(/<h1 class="[^"]*font-bold[^"]*">Jobs<\/h1>/)
})

it('StudioPage marks itself so the Studio button and tab sizes apply only there', () => {
  expect(renderToStaticMarkup(<StudioPage>x</StudioPage>)).toContain('data-studio=""')
})

it('StudioCard: a section named by its h2 title bar, with the count pill and actions in the bar', () => {
  const html = renderToStaticMarkup(<StudioCard title="Punch list" count="4 open" actions={<button>Add</button>}><p>body</p></StudioCard>)
  const id = html.match(/aria-labelledby="([^"]+)"/)![1]
  expect(html.startsWith('<section')).toBe(true)
  expect(html).toContain(`<h2 id="${id}"`)
  expect(html).toContain('>Punch list</h2>')
  expect(html).toContain('4 open')
  expect(html.indexOf('Add')).toBeLessThan(html.indexOf('body'))
  expect(html).not.toContain(' p-4') // the frame has no padding: the bar and rows run to its edges
})

it('StudioCard leaves the count out when there is none and can be an aside', () => {
  const html = renderToStaticMarkup(<StudioCard as="aside" title="Preview" />)
  expect(html.startsWith('<aside')).toBe(true)
  expect(html).not.toContain('font-mono')
})

it('EmptyState sits in the card body with its sentence and action', () => {
  const html = renderToStaticMarkup(<EmptyState icon={<svg />} action={<button>Add</button>}>No sites yet.</EmptyState>)
  expect(html).toContain('>No sites yet.</p>')
  expect(html).toContain('<button>Add</button>')
  expect(html).toContain('px-4')
  expect(renderToStaticMarkup(<EmptyState>None.</EmptyState>)).not.toContain('aria-hidden')
})

it('chips and tables are 44 px / 16 px where the rules say', () => {
  expect(CHIP_FILTER).toContain('pointer-coarse:min-h-11')
  expect(CHIP_FILTER).toContain('aria-pressed:bg-navy-50')
  expect(CHIP_BAR).toContain('max-sm:overflow-x-auto')
  expect(CELL_SUB).toContain('max-sm:text-base')
  expect(TBL_HEAD).toContain('sticky')
})

it('ROW_EDGE draws the inset before: bar in each tone', () => {
  expect(ROW_EDGE.prog).toContain('before:bg-status-prog')
  expect(ROW_EDGE.navy).toContain('before:bg-navy')
  expect(ROW_EDGE.todo).toContain('relative')
})

it('Bar says its value in words and fills to the share, clamped', () => {
  const html = renderToStaticMarkup(<Bar value={52} max={96} label="52 of 96 tested" />)
  expect(html).toContain('role="img" aria-label="52 of 96 tested"')
  expect(html).toMatch(/width:54\.1\d*%/)
  expect(renderToStaticMarkup(<Bar value={5} max={0} label="none" />)).toContain('width:0%')
  expect(renderToStaticMarkup(<Bar value={9} max={4} label="over" />)).toContain('width:100%')
})

it('Ring: a 100-long path filled to the share, its label for screen readers', () => {
  const html = renderToStaticMarkup(<Ring pct={50} label="Closeout 2 of 4 ready" value="50%" caption="2 of 4 ready" />)
  expect(html).toContain('aria-label="Closeout 2 of 4 ready"')
  expect(html).toContain('pathLength="100"')
  expect(html).toContain('stroke-dasharray="50 100"')
  expect(html).toContain('2 of 4 ready')
})
