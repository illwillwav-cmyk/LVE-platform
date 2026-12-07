import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import type { CloseoutData } from '@/lib/closeout'
import { CloseoutChecklist } from './closeout-checklist'

const data: CloseoutData = {
  job: { id: 'j', status: 'active', warranty_start: null, warranty_months: 12, completed_at: null, completed_by: null },
  punch: [{ id: 'p', title: 'Tile', status: 'todo' }], asBuilts: [{ id: 'f', file_name: 'a.pdf', created_at: '2026-12-01T00:00:00Z' }], signoffs: [],
}

it('is an ordered list of the four rows, each saying Done or Open to a screen reader, with 44 px actions on touch', () => {
  const html = renderToStaticMarkup(<CloseoutChecklist data={data} onAction={() => {}} />)
  expect(html.startsWith('<ol')).toBe(true)
  expect(html.match(/<li /g)).toHaveLength(4)
  expect(html).toContain('<span class="sr-only">: Done</span>')
  expect(html.match(/<span class="sr-only">: Open<\/span>/g)).toHaveLength(3)
  expect(html).toContain('Open · 1 open of 1')
  expect(html).toContain('md:pointer-coarse:h-11')
  expect(html).toMatch(/aria-hidden="true" class="[^"]*bg-status-done[^"]*"><svg/)   // the done row's filled box
})
