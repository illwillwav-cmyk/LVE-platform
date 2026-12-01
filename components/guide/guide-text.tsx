// Crew-safe: draws guide text from parseGuideText's blocks as React elements. Never sets HTML.
import { parseGuideText, type Inline } from '@/lib/guide-text'

function Parts({ parts }: { parts: Inline[] }) {
  return parts.map((p, i) => {
    const text = p.bold ? <strong>{p.text}</strong> : p.text
    return p.href
      ? <a key={i} href={p.href} rel="noreferrer noopener" target="_blank" className="break-all text-primary underline">{text}</a>
      : <span key={i}>{text}</span>
  })
}

export function GuideText({ text }: { text: string }) {
  return (
    <div className="space-y-2">
      {parseGuideText(text).map((b, i) =>
        b.type === 'p' ? <p key={i} className="whitespace-pre-line"><Parts parts={b.parts} /></p>
        : b.type === 'ul' ? <ul key={i} className="list-disc space-y-1 pl-6">{b.items.map((it, j) => <li key={j}><Parts parts={it} /></li>)}</ul>
        : <ol key={i} className="list-decimal space-y-1 pl-6">{b.items.map((it, j) => <li key={j}><Parts parts={it} /></li>)}</ol>)}
    </div>
  )
}
