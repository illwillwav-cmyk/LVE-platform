import Link from 'next/link'
import { emailConfigured } from '@/lib/email-server'
import { requireOffice } from '@/lib/auth'

// The short form of docs/lve-proposal-email-setup.md (full notes live in the company’s own docs).
export default async function EmailSetupPage() {
  await requireOffice()
  return (
    <article className="flex max-w-2xl flex-col gap-3 text-base sm:text-sm">
      <h1 className="text-xl font-semibold">Sending proposals from LVE</h1>
      <p role="status">{emailConfigured() ? 'Email is set up.' : 'Email isn’t set up yet. Until it is, use Copy link on the proposal.'}</p>
      <p>LVE emails proposals through Resend, from your company domain, with the proposal PDF attached and a Review and sign button.</p>
      <ol className="flex list-decimal flex-col gap-2 pl-5">
        <li><b>Pick the sending address</b> (the estimating lead). Recommended: one shared address such as proposals@acme-lv.test. Customers see “&lt;estimator&gt; at Acme Low Voltage”, and replies go to the estimator who sent it.</li>
        <li><b>Resend account</b> (the owner). A separate Resend account for the company is recommended, so the company owns it.</li>
        <li><b>Connect the domain</b> (whoever runs the DNS). In Resend, Domains → Add domain (a sending subdomain such as send.acme-lv.test), add the MX, SPF and DKIM records it shows at the DNS host, then press Verify. The company’s normal email is not affected.</li>
        <li><b>Turn it on</b> (whoever owns Netlify). In Resend, API Keys → Create with Sending access only. In Netlify, Site configuration → Environment variables, add <code>RESEND_API_KEY</code> (paste it there yourself, never in chat or code) and <code>LVE_EMAIL_FROM</code> (the chosen address), then redeploy.</li>
      </ol>
      <p>After that, <b>Email proposal</b> shows on the Proposal tab, and follow-ups go out on day 3 and day 7 at 8 am. Send one real proposal to yourself first to check delivery, the PDF and signing.</p>
      <p className="text-muted-foreground">Set up DNS and keys yourself; never paste keys in chat or code.</p>
      <Link className="self-start underline" href="/settings?tab=company">Back to Settings</Link>
    </article>
  )
}
