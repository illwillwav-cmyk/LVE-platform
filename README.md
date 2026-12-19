# LVE

LVE is a web app for low-voltage contractors: security cameras, access control, network cabling and AV. It covers the whole job, from walking the site to handing it over:

- **Estimating:** a parts and labour catalogue, assemblies, and takeoff on PDF drawings (count devices, measure cable runs). Pricing with markups, proposals as PDFs, and Excel bills of materials.
- **Jobs:** an accepted estimate becomes a job with tasks, a material list and a frozen budget. Change orders, milestones, scheduling and visits, and job costing (bid against actual hours and material).
- **Purchasing:** vendors, price lists and purchase orders.
- **Field app** (phone first) for techs and supervisors: today's jobs, check in and check out, task progress with photos, problems, material requests and daily reports.
- **Closeout:** a punch list, as-builts, a test-and-aim sign-off, the customer's signature on screen, and the warranty.
- **Device registry:** each installed camera, reader or switch with its serial, MAC, IP and switch port. Scan barcodes with the phone camera, and download a device schedule as Excel or PDF.
- **Office:** a home page each person can arrange, requests and site walks on the schedule, Cmd+K search (sites search inside their attached files too), a Gantt chart with milestone targets, service calls, live estimates (see who else is in and their saves within a second), assemblies saved from estimate lines, and proposals sent by email with e-signing and reminders.
- **RFIs:** build a request for information, send the customer a link to answer it online, and get a PDF.
- **Studio look:** a new app shell (sidebar, header, ⌘K) across office, field and tech screens, a schedule look-ahead, job plans, device icons and a field weather card.
- **Settings and permissions:** settings in sections with a change history, roles with fine-grained permissions (who can manage people, see money, approve purchases), field rules, inventory value with multi-item receiving, and resumable uploads up to 5 GB.
- **Job walks and instructions:** assign one or more people to a job walk (techs see the walks they're on), mark up walk prints, and pop up special instructions on a task with a record of who read them.
- **Meeting reports:** upload a meeting report's PDF and action list; everyone sees their action items on their home screen and gets a bell when one is theirs.
- **Trash:** the office deletes estimates, jobs, service calls, customers, sites, walks, meeting reports and POs to Settings → Trash and restores them; a record with live work under it says what to delete first.
- **Jobber quote updates:** pushing an estimate again rewrites its draft quote in Jobber; a quote already sent gets a fresh draft instead.
- **Phone notifications:** turn on push on a phone or computer and LVE notices arrive even with the app closed (needs VAPID keys set in your host; sends nothing without them). Every button on a touch screen is 44px tall.
- **AI connector (MCP):** office users can connect Claude, ChatGPT or Copilot to LVE; the AI acts as them, under the same row-level security.
- **Workflow improvements:** a Late tag on POs that won't arrive before the next visit, a check before proposals go out with $0 lines, publish-then-email in one step, and a scheduled Jobber sync.
- **Field guides:** step-by-step guides with photos, in folders, with a Quick or Full view.
- **Credential vault:** site logins kept encrypted, office only. It stays off until you set the vault keys yourself.
- **Jobber link (optional):** import customers and jobs, and push quotes. Without Jobber it runs on made-up sample data.

Techs never see prices or costs. The database enforces this with row-level security, and tests check it.

## Stack

Next.js 16 and React 19, TanStack Query, Tailwind with shadcn/Base UI, and Supabase (Postgres, auth, storage, row-level security). Tests use Vitest, pgTAP and Playwright.

## Run it on your computer

You need Node 22 or newer and Docker Desktop running.

```bash
npm install
npx supabase start          # first run downloads the local database images; it takes a while
cp .env.example .env.local  # then paste the URL and keys that `npx supabase status` prints
npm run db:dev              # sample data plus three dev logins
npm run dev                 # open http://localhost:3000
```

The dev logins (office, tech and supervisor) are the `SEED_*` lines in `.env.local`. They exist only on your machine. Log in as the tech on a phone-sized window to see the field app.

`JOBBER_FAKE=1` in `.env.example` uses sample customers instead of a real Jobber account. Leave it on unless you have your own Jobber developer app.

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Runs the app with live reload |
| `npm test` | Unit tests |
| `npm run lint` / `npx tsc --noEmit` | Code style and type checks. On a fresh clone, run `npx next typegen` once before `tsc` |
| `npm run db:test` | Database tests (who can read and write what). **Wipes the local database** |
| `npx playwright test` | Browser tests. The first time, run `npx playwright install chromium`, and free up port 3000. **Wipes the local database** |
| `npm run db:dev` | Restores the sample data and logins. Run it after `db:test` or the browser tests |
| `npm run db:types` | Regenerates `lib/database.types.ts` after a database change |

## Where things are

- `app/`: pages. `(app)` is the office, `(field)` the supervisor, `(tech)` the tech app, and `api/` the server routes.
- `components/`: screens and UI pieces. `components/tech` is crew-safe: no money.
- `lib/`: the rules (pricing, costing, closeout, devices…), each with a `*.test.ts` beside it.
- `supabase/migrations/`: the database, in order. `supabase/tests/` holds the pgTAP tests, including the "tech wall" tests that keep money away from crew.
- `e2e/`: Playwright browser tests.

## Make it yours

- Company name, address and default markups are under **Settings** in the app.
- The logo is `public/logo.png`, and the app icons are in `public/icons/`. Replace them with your own; they are plain placeholders.

## Deploying

It runs on any Next.js host with a Supabase project. Push the migrations with `npx supabase db push` to your own project, and set the same environment variables as `.env.local`, with real keys and no `JOBBER_FAKE`. `scripts/deploy-netlify.sh` is one way to deploy to Netlify.

## License

Shared with friends to look at and learn from. Ask before using it commercially.
