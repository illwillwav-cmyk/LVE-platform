// Crew-safe and pure: the field guide's plain-text format. Text is stored as typed and drawn as React elements from
// these blocks, never as HTML. Only '- ' bullets, '1. ' numbered lines, **bold** and http(s) links are special.

export type Inline = { text: string; bold?: true; href?: string }
export type Block = { type: 'p'; parts: Inline[] } | { type: 'ul' | 'ol'; items: Inline[][] }

const BULLET = /^\s*- (.*)$/
const NUMBERED = /^\s*\d+\. (.*)$/
const LINK = /https?:\/\/\S+/g
const BOLD = /\*\*(.+?)\*\*/g

function links(text: string, bold: boolean): Inline[] {
  const out: Inline[] = []
  const push = (p: Inline) => { if (p.text) out.push(bold ? { ...p, bold: true } : p) }
  let at = 0
  for (const m of text.matchAll(LINK)) {
    const href = m[0].replace(/[.,);]+$/, '')   // the sentence's own punctuation is not part of the address
    push({ text: text.slice(at, m.index) })
    push({ text: href, href })
    at = m.index + href.length
  }
  push({ text: text.slice(at) })
  return out
}

function inline(text: string): Inline[] {
  const out: Inline[] = []
  let at = 0
  for (const m of text.matchAll(BOLD)) {
    out.push(...links(text.slice(at, m.index), false), ...links(m[1], true))
    at = m.index + m[0].length
  }
  return [...out, ...links(text.slice(at), false)]
}

export function parseGuideText(text: string): Block[] {
  const blocks: Block[] = []
  let para: string[] = []
  let list = null as { type: 'ul' | 'ol'; items: string[] } | null   // `as`: flush() resets it, which TS cannot see
  const flush = () => {
    if (para.length) blocks.push({ type: 'p', parts: inline(para.join('\n')) })
    if (list) blocks.push({ type: list.type, items: list.items.map(inline) })
    para = []
    list = null
  }
  for (const line of text.split(/\r?\n/)) {
    const bullet = BULLET.exec(line)
    const numbered = bullet ? null : NUMBERED.exec(line)
    const type = bullet ? 'ul' : numbered ? 'ol' : null
    if (!line.trim()) flush()
    else if (type) {
      if (list?.type !== type) flush()
      list ??= { type, items: [] }
      list.items.push((bullet ?? numbered)![1])
    } else {
      if (list) flush()
      para.push(line)
    }
  }
  flush()
  return blocks
}

export const hasPrice = (text: string) => /\$\s*\d/.test(text)   // the database's own pattern
export const PRICE_MESSAGE = 'No prices in the field guide: every tech reads it.'
// Trimmed, non-empty lines: tools and materials, done looks like.
export const lines = (text: string): string[] => text.split('\n').map((l) => l.trim()).filter(Boolean)
