-- Indexes for filters and orders the app runs often and had none. Each names the reads it serves.
-- Already covered, so not added: estimates.parent_estimate_id (estimates_phase_no_key leads with it), tasks.job_id
-- (tasks_job_id_section_id_key), time_entries.job_id (time_entries_job_id_started_at_idx).

-- Who is on site now: Home (lib/home.ts fetchOfficeHome), the field board (lib/field.ts), a tech's open entry
-- (lib/time.ts fetchMyOpenEntry, lib/inventory.ts) and the /time day's carried-over visits (lib/time.ts fetchDayTime).
create index if not exists time_entries_open_started_at_idx on public.time_entries (started_at) where ended_at is null;
-- Time by date, every job: the dashboard's week (lib/dashboard.ts fetchDashboard) and the /time day (lib/time.ts fetchDayTime).
create index if not exists time_entries_started_at_idx on public.time_entries (started_at);

-- A site's and a customer's history and counts (lib/customers.ts loadEstimates, loadCounts).
create index if not exists estimates_property_id_idx on public.estimates (property_id);
create index if not exists estimates_customer_id_idx on public.estimates (customer_id);
-- The Estimates list, newest first (app/(app)/estimates/page.tsx estimatesQuery: order created_at desc, id).
create index if not exists estimates_created_at_idx on public.estimates (created_at desc, id);

-- Every "active jobs" read: Home, the tech's jobs, the field board, stock (lib/home.ts, lib/tech.ts fetchMyJobs,
-- lib/field.ts, lib/inventory.ts: .eq('status', 'active')).
create index if not exists jobs_status_idx on public.jobs (status);
-- A site's and a customer's jobs (lib/customers.ts loadJobs, loadCounts).
create index if not exists jobs_property_id_idx on public.jobs (property_id);
create index if not exists jobs_customer_id_idx on public.jobs (customer_id);
-- The Estimates list's job embed (jobs!jobs_estimate_id_fkey) reads every status, so the partial
-- jobs_one_live_per_estimate can't serve it.
create index if not exists jobs_estimate_id_idx on public.jobs (estimate_id);

-- Tasks waiting for review on Home (lib/home.ts fetchOfficeHome: .eq('status', 'review')).
create index if not exists tasks_status_idx on public.tasks (status);
