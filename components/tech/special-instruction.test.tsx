import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { InstructionBody, okLabel, SpecialInstructionBox } from '@/components/tech/special-instruction'

describe('the special-instruction popup', () => {
  it('counts OK down from 5 and only then says plain OK', () => {
    expect([5, 4, 3, 2, 1, 0].map(okLabel)).toEqual(['OK (5)', 'OK (4)', 'OK (3)', 'OK (2)', 'OK (1)', 'OK'])
  })
  it('opens with OK locked, the task title and the text with its line breaks kept', () => {
    const html = renderToStaticMarkup(<InstructionBody title="Demo server" text={'Back up first\nThen demo'} left={5} onOk={vi.fn()} />)
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>OK \(5\)<\/button>/)
    expect(html).toContain('Special instruction')
    expect(html).toContain('Demo server')
    expect(html).toContain('whitespace-pre-wrap">Back up first\nThen demo')
  })
  it('unlocks OK when the count reaches 0, and has no other button (no close X)', () => {
    const html = renderToStaticMarkup(<InstructionBody title="Demo server" text="x" left={0} onOk={vi.fn()} />)
    expect(html).toMatch(/>OK<\/button>/)
    expect(html).not.toContain(`disabled=""`)
    expect(html.match(/<button/g)).toHaveLength(1)
  })
})

describe('the box on the task card', () => {
  it('shows the instruction in amber', () => {
    const html = renderToStaticMarkup(<SpecialInstructionBox text="Demo the OpenEye server" />)
    expect(html).toContain('bg-amber-50')
    expect(html).toContain('Demo the OpenEye server')
  })
  it('shows nothing for a blank instruction', () => expect(renderToStaticMarkup(<SpecialInstructionBox text="  " />)).toBe(''))
})
