import Link from 'next/link'
import { emailConfigured } from '@/lib/email-server'
import { requireOffice } from '@/lib/auth'
import { CARD_BODY, CARD_ROW, CARD_ROWS, PageHead, StudioCard, StudioPage } from '@/components/ui/studio-page'

const ROW = `${CARD_ROW} items-start`
const NUM = 'grid size-6 shrink-0 place-items-center rounded-md bg-navy-50 font-mono text-xs font-semibold text-navy max-sm:text-base'

// The short form of docs/lve-proposal-email-setup.md (the full notes are in the LVE repository).
export default async function EmailSetupPage() {
  await requireOffice()
  return (
    <StudioPage className="text-base sm:text-sm">
      <PageHead eyebrow="Settings" title="Sending proposals from LVE"
        meta={<p role="status" className="max-sm:text-base">{emailConfigured() ? 'Email is set up.' : 'Email isn’t set up yet. Until it is, use Copy link on the proposal.'}</p>} />
      <StudioCard title="Steps" count={4} className="max-w-3xl">
        <p className={`${CARD_BODY} border-b border-line2`}>LVE emails proposals through Resend, from your company domain, with the proposal PDF attached and a Review and sign button.</p>
        <ol className={CARD_ROWS}>
          <li className={ROW}>
            <span className={NUM}>1</span>
            <div className="min-w-0 flex-1"><b className="text-ink">Pick the sending address</b> (the estimating lead). Recommended: one shared address such as proposals@acme-lv.test. Customers see “&lt;estimator&gt; at Acme Low Voltage”, and replies go to the estimator who sent it.</div>
          </li>
          <li className={ROW}>
            <span className={NUM}>2</span>
            <div className="min-w-0 flex-1"><b className="text-ink">Resend account</b> (the owner). A separate Resend account for the company is recommended, so the company owns it.</div>
          </li>
          <li className={ROW}>
            <span className={NUM}>3</span>
            <div className="min-w-0 flex-1"><b className="text-ink">Connect the domain</b> (whoever runs the DNS). In Resend, Domains → Add domain (a sending subdomain such as send.acme-lv.test), add the MX, SPF and DKIM records it shows at the DNS host, then press Verify. The company’s normal email is not affected.</div>
          </li>
          <li className={ROW}>
            <span className={NUM}>4</span>
            <div className="min-w-0 flex-1"><b className="text-ink">Turn it on</b> (whoever owns Netlify). In Resend, API Keys → Create with Sending access only. In Netlify, Site configuration → Environment variables, add <code>RESEND_API_KEY</code> (paste it there yourself, never in chat or code) and <code>LVE_EMAIL_FROM</code> (the chosen address), then redeploy.</div>
          </li>
        </ol>
        <p className={`${CARD_BODY} border-t border-line2`}>After that, <b>Email proposal</b> shows on the Proposal tab, and follow-ups go out on day 3 and day 7 at 8 am. Send one real proposal to yourself first to check delivery, the PDF and signing.</p>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line2 px-4 py-3">
          <p className="text-ink-muted">Full notes: docs/lve-proposal-email-setup.md in the LVE repository.</p>
          <Link className="ml-auto underline pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center" href="/settings?tab=company">Back to Settings</Link>
        </div>
      </StudioCard>
    </StudioPage>
  )
}
