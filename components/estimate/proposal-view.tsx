import { formatCents } from '@/lib/money'
import { details, formatUnitPrice, showOf, siteLine, totalLabel, alternatesNote, type ProposalSection, type ProposalShow, type ProposalSnapshot } from '@/lib/proposal'

const Small = ({ text }: { text: string }) => (text ? <div className="text-xs font-normal text-muted-foreground">{text}</div> : null)

// Renders only a ProposalSnapshot, so the customer's page and the editor's preview show exactly what was stored.
function SectionsTable({ sections, qty, unitPrice, material, price, totalsPosition = 'top' }: {
  sections: ProposalSection[]; qty: boolean; unitPrice: boolean; material?: boolean; price: boolean; totalsPosition?: 'top' | 'bottom'
}) {
  const showMat = !!material
  return (
    <table className="w-full table-fixed text-sm">
      <thead>
        <tr className="border-b text-left">
          <th className="py-1.5 font-medium">Description</th>
          {qty && <th className="w-12 py-1.5 text-right font-medium sm:w-24">Qty</th>}
          {qty && <th className="w-10 py-1.5 pl-2 font-medium sm:w-16">Unit</th>}
          {/* no room for extra columns on a phone: there the unit price goes under the description */}
          {unitPrice && <th className="hidden w-28 py-1.5 text-right font-medium sm:table-cell">Unit price</th>}
          {showMat && <th className="w-22 py-1.5 text-right font-medium sm:w-28">Material</th>}
          {price && <th className="w-22 py-1.5 text-right font-medium sm:w-32">Price</th>}
        </tr>
      </thead>
      {sections.map((s) => {
        const atBottom = totalsPosition === 'bottom' && s.lines.length > 0 && (price || showMat) && (s.priceCents !== null || s.materialCents !== undefined)
        return (
          <tbody key={s.id} className="tabular-nums">
            <tr className="border-b bg-muted/40 font-medium">
              <td className="py-1.5 break-words" colSpan={qty ? 3 : 1}>{s.name}<Small text={details(s, { omitMaterial: showMat })} /></td>
              {unitPrice && <td className="hidden sm:table-cell" />}
              {showMat && <td className="text-right">{!atBottom && s.materialCents !== undefined && formatCents(s.materialCents)}</td>}
              {price && <td className="text-right">{!atBottom && s.priceCents !== null && formatCents(s.priceCents)}</td>}
            </tr>
            {s.lines.map((l, i) => (
              <tr key={i} className="border-b">
                <td className="py-1.5 pl-3 break-words">
                  {l.description}
                  <Small text={details(l, { omitMaterial: showMat })} />
                  {l.unitPriceCents !== undefined && <div className="text-xs text-muted-foreground sm:hidden">{formatUnitPrice(l.unitPriceCents)} each</div>}
                </td>
                {qty && <td className="text-right">{l.quantity}</td>}
                {qty && <td className="truncate pl-2">{l.unit}</td>}
                {unitPrice && <td className="hidden text-right sm:table-cell">{l.unitPriceCents !== undefined && formatUnitPrice(l.unitPriceCents)}</td>}
                {showMat && <td className="text-right">{l.materialCents !== undefined && formatCents(l.materialCents)}</td>}
                {price && <td className="text-right">{l.priceCents !== null && formatCents(l.priceCents)}</td>}
              </tr>
            ))}
            {atBottom && (
              <tr className="border-b bg-muted/20 font-medium">
                <td className="py-1.5 pl-3 text-right text-xs uppercase tracking-wide text-muted-foreground" colSpan={qty ? 3 : 1}>{s.name} total</td>
                {unitPrice && <td className="hidden sm:table-cell" />}
                {showMat && <td className="text-right">{s.materialCents !== undefined && formatCents(s.materialCents)}</td>}
                {price && <td className="text-right">{s.priceCents !== null && formatCents(s.priceCents)}</td>}
              </tr>
            )}
          </tbody>
        )
      })}
    </table>
  )
}

function Text({ title, body }: { title: string; body: string }) {
  if (!body.trim()) return null
  return (
    <section className="flex flex-col gap-1">
      <h2 className="font-semibold">{title}</h2>
      <p className="text-sm break-words whitespace-pre-wrap">{body}</p>
    </section>
  )
}

function Alternates({ sections, show, note }: { sections: ProposalSection[]; show: ProposalShow; note: boolean }) {
  if (!sections.length) return null
  const altPriced = show.alternates === 'priced'
  return (
    <section className="flex flex-col gap-2">
      <h2 className="font-semibold">Alternates ({altPriced ? 'priced separately, ' : ''}not included in the total)</h2>
      <SectionsTable
        sections={sections}
        qty={show.quantities}
        unitPrice={altPriced && show.unitPrices}
        material={altPriced && show.materialColumn}
        price={altPriced}
        totalsPosition={show.sectionTotalsPosition}
      />
      {altPriced && note && <p className="text-xs text-muted-foreground">Alternates are priced before tax.</p>}
    </section>
  )
}

export function ProposalView({ snapshot: s }: { snapshot: ProposalSnapshot }) {
  const show = showOf(s)
  return (
    <article className="flex flex-col gap-6 bg-white p-3 text-neutral-900 sm:p-8" aria-label="Proposal">
      <header className="flex flex-wrap items-start justify-between gap-6">
        {show.company && (
          <div className="flex min-w-0 flex-col gap-2">
            {/* eslint-disable-next-line @next/next/no-img-element -- a plain image keeps the page free of loaders */}
            <img src="/logo.png" alt={s.company.name} className="h-10 w-auto max-w-full self-start object-contain object-left sm:h-12" />
            <div className="text-sm break-words whitespace-pre-wrap">
              <div className="font-semibold">{s.company.name}</div>
              {s.company.address}
              {s.company.phone && <div>{s.company.phone}</div>}
              {s.company.email && <div>{s.company.email}</div>}
            </div>
          </div>
        )}
        <div className="text-sm tabular-nums sm:text-right">
          <div className="text-lg font-semibold">Proposal {s.number}</div>
          <div>{s.date}</div>
        </div>
      </header>

      <section className="text-sm break-words">
        <div className="text-muted-foreground">Prepared for</div>
        <div className="font-medium">{s.customer.companyName || s.customer.name}</div>
        {siteLine(s.customer) && <div>{`Site: ${siteLine(s.customer)}`}</div>}
      </section>

      {/* The scope of work is always the first block under the header, before any pricing. */}
      <h1 className="text-xl font-semibold break-words">{s.title}</h1>
      {/* a proposal sent before the switches keeps the heading it was sent with */}
      <Text title={s.show ? 'Scope of work' : 'Scope'} body={s.scope} />

      {s.phases ? s.phases.map((ph) => (
        <section key={ph.phaseNo} className="flex flex-col gap-3">
          <h2 className="font-semibold break-words">Phase {ph.phaseNo}: {ph.title}</h2>
          <SectionsTable
            sections={ph.sections}
            qty={show.quantities}
            unitPrice={show.unitPrices}
            material={show.materialColumn && (show.sectionTotals || show.linePrices)}
            price={show.sectionTotals || show.linePrices}
            totalsPosition={show.sectionTotalsPosition}
          />
          <Alternates sections={ph.alternates} show={show} note={alternatesNote(s)} />
          <div className="ml-auto flex w-64 max-w-full justify-between text-sm font-medium tabular-nums">
            <span>Phase {ph.phaseNo} total</span><span>{formatCents(ph.totalCents)}</span>
          </div>
        </section>
      )) : (
        <SectionsTable
          sections={s.sections}
          qty={show.quantities}
          unitPrice={show.unitPrices}
          material={show.materialColumn && (show.sectionTotals || show.linePrices)}
          price={show.sectionTotals || show.linePrices}
          totalsPosition={show.sectionTotalsPosition}
        />
      )}

      <div className="ml-auto flex w-64 max-w-full flex-col gap-1 text-sm tabular-nums">
        <dl className="grid grid-cols-2 gap-y-1">
          {s.subtotalCents !== null && <><dt>Subtotal</dt><dd className="text-right">{formatCents(s.subtotalCents)}</dd></>}
          {s.taxCents !== null && <><dt>Tax</dt><dd className="text-right">{formatCents(s.taxCents)}</dd></>}
          <dt className="font-semibold">{totalLabel(s)}</dt>
          <dd className="text-right font-semibold">{formatCents(s.totalCents)}</dd>
        </dl>
        <Small text={details(s)} />
      </div>

      <Alternates sections={s.alternates} show={show} note={alternatesNote(s)} />

      <Text title="Inclusions" body={s.inclusions} />
      <Text title="Exclusions" body={s.exclusions} />
      <Text title="Terms" body={s.terms} />

      {show.signature && (
        <section className="flex flex-col gap-8 text-sm">
          <h2 className="font-semibold">Acceptance</h2>
          {['Accepted by (print name)', 'Signature', 'Date'].map((label) => (
            <div key={label} className="max-w-sm border-t border-neutral-900 pt-1 text-xs text-muted-foreground">{label}</div>
          ))}
        </section>
      )}
    </article>
  )
}
