-- Office flow part 2 (spec 2026-12-01-lve-office-flow-design.md §2–3): emailed proposals with day 3 / day 7 reminders,
-- customer requests (leads) with walks booked on the schedule, and one quick-search read. Everything here is office-only.

-- ============================================================================
-- 1. EMAILED PROPOSALS
-- ============================================================================
-- Per estimate, not per proposal: a sent proposal's row is frozen with its locked version (proposals_update).
alter table public.estimates add column reminders_on boolean not null default true;
alter table public.company_settings add column proposal_email_message text not null
  default 'Thank you for the opportunity. Your proposal is attached as a PDF. You can review it and sign online with the button below.'
  check (length(proposal_email_message) <= 4000);

-- One row per email: the first send ('sent', from the office's own session) and each reminder (the scheduled
-- function, with the secret key). A failed send is logged too, with its error and no provider id.
create table public.proposal_emails (
  id uuid primary key default gen_random_uuid(),
  estimate_id uuid not null references public.estimates on delete cascade,
  version_id uuid not null references public.estimate_versions on delete cascade,
  kind text not null check (kind in ('sent', 'reminder')),
  to_email text not null check (length(to_email) between 3 and 320),
  cc text[] not null default '{}' check (cardinality(cc) <= 10),
  subject text not null default '' check (length(subject) <= 300),
  sent_by uuid null default auth.uid() references public.profiles on delete set null,
  sent_at timestamptz not null default now(),
  provider_id text null check (length(provider_id) <= 200),
  error text null check (length(error) <= 2000)
);
create index proposal_emails_version_idx on public.proposal_emails (version_id, sent_at);
create index proposal_emails_estimate_idx on public.proposal_emails (estimate_id, sent_at desc);
create index proposal_emails_sent_at_idx on public.proposal_emails (sent_at);

revoke all on public.proposal_emails from anon, authenticated;
grant select, insert on public.proposal_emails to authenticated;
alter table public.proposal_emails enable row level security;
create policy proposal_emails_select on public.proposal_emails for select to authenticated using (private.is_office());
-- the office logs its own first sends; reminders are written by the scheduled function (secret key, no RLS)
create policy proposal_emails_insert on public.proposal_emails for insert to authenticated
  with check (private.is_office() and kind = 'sent' and sent_by = auth.uid());

-- The estimator's bell: "Reminder sent: …". The notice links the email row; its words are written in lib/notifications.ts.
alter type public.notification_kind add value 'proposal_reminder';
alter table public.notifications add column proposal_email_id uuid null references public.proposal_emails on delete cascade;
create index notifications_proposal_email_idx on public.notifications (proposal_email_id) where proposal_email_id is not null;

-- ============================================================================
-- 2. CUSTOMER REQUESTS (leads)
-- ============================================================================
create table public.customer_requests (
  id uuid primary key default gen_random_uuid(),
  request_number integer generated always as identity unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid null default auth.uid() references public.profiles on delete set null,
  -- a known customer, or a new prospect by name/phone/email
  customer_id uuid null references public.customers on delete set null,
  property_id uuid null references public.properties on delete set null,
  contact_name text not null default '' check (length(contact_name) <= 200),
  contact_phone text not null default '' check (length(contact_phone) <= 50),
  contact_email text not null default '' check (length(contact_email) <= 320),
  site_address text not null default '' check (length(site_address) <= 500),
  what_for text not null default '' check (length(what_for) <= 500),
  source text not null default 'call' check (source in ('call', 'website', 'referral', 'jobber', 'other')),
  notes text not null default '' check (length(notes) <= 10000),
  estimator_id uuid null references public.profiles on delete set null,
  status text not null default 'new' check (status in ('new', 'walk_scheduled', 'estimating', 'won', 'lost')),
  walk_id uuid null references public.job_walks on delete set null,
  estimate_id uuid null references public.estimates on delete set null,
  constraint customer_requests_who check (customer_id is not null or contact_name <> '' or contact_phone <> '' or contact_email <> '')
);
create index customer_requests_status_idx on public.customer_requests (status, created_at desc);
create index customer_requests_estimate_idx on public.customer_requests (estimate_id) where estimate_id is not null;

create trigger customer_requests_touch before update on public.customer_requests
  for each row execute function private.touch_job_walk_updated_at();

revoke all on public.customer_requests from anon, authenticated;
grant select, insert, update, delete on public.customer_requests to authenticated;
alter table public.customer_requests enable row level security;
create policy customer_requests_office on public.customer_requests for all to authenticated
  using (private.is_office()) with check (private.is_office());

-- ============================================================================
-- 3. A WALK BOOKED ON THE SCHEDULE
-- ============================================================================
-- One visit per walk, on the walk itself (job_schedules rows need a job, and a walk has none yet). The board shows it
-- as "Walk: <site>" in the assignee's lane; office and supervisors read walks as before.
alter table public.job_walks
  add column visit_starts_at timestamptz null,
  add column visit_ends_at timestamptz null,
  add column visit_assignee_id uuid null references public.profiles on delete set null,
  add constraint job_walks_visit_shape check (
    (visit_starts_at is null and visit_ends_at is null)
    or (visit_starts_at is not null and visit_ends_at is not null and visit_ends_at > visit_starts_at));
create index job_walks_visit_starts_idx on public.job_walks (visit_starts_at) where visit_starts_at is not null;

-- ============================================================================
-- 4. QUICK SEARCH (Ctrl/Cmd+K)
-- ============================================================================
-- Estimates, jobs, requests and customers by number, title or name; sites through search_sites (job numbers, address,
-- customer, notes). Office only, security invoker: row-level security still decides. At most 8 of each kind.
create function public.quick_search(q text)
returns table (kind text, id uuid, label text, detail text)
language plpgsql stable security invoker set search_path = '' as $$
declare
  v_q text := trim(coalesce(q, ''));
  v_pat text;
  v_num int;
begin
  if not private.is_office() then raise exception 'office only' using errcode = '42501'; end if;
  if length(v_q) < 2 then return; end if;
  v_pat := '%' || replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  v_num := nullif(substring(v_q from '^(?:[a-zA-Z]-?)?(\d{1,7})$'), '')::int;

  return query (
    select 'estimate'::text, e.id,
           case when e.change_order_no is not null then 'CO-' || e.change_order_no else 'E-' || coalesce(e.estimate_number::text, '?') end || ' ' || e.title,
           coalesce(nullif(c.company_name, ''), c.name, '')
      from public.estimates e left join public.customers c on c.id = e.customer_id
     where not e.is_template and (e.estimate_number = v_num or e.title ilike v_pat or c.name ilike v_pat or c.company_name ilike v_pat)
     order by (e.estimate_number = v_num) desc nulls last, e.created_at desc limit 8)
  union all (
    select 'job', j.id, 'J-' || j.job_number || coalesce('-' || j.phase_no, '') || ' ' || j.title, j.customer_name
      from public.jobs j
     where j.job_number = v_num or j.title ilike v_pat or j.customer_name ilike v_pat or j.site_address ilike v_pat
     order by (j.job_number = v_num) desc nulls last, j.created_at desc limit 8)
  union all (
    select 'request', r.id, 'R-' || r.request_number || ' ' || coalesce(nullif(r.what_for, ''), 'Request'),
           coalesce(nullif(c.company_name, ''), nullif(c.name, ''), r.contact_name)
      from public.customer_requests r left join public.customers c on c.id = r.customer_id
     where r.request_number = v_num or r.what_for ilike v_pat or r.contact_name ilike v_pat or r.site_address ilike v_pat
        or r.contact_phone ilike v_pat or r.contact_email ilike v_pat or c.name ilike v_pat or c.company_name ilike v_pat
     order by (r.request_number = v_num) desc nulls last, r.created_at desc limit 8)
  union all (
    select 'customer', c.id, coalesce(nullif(c.company_name, ''), c.name), c.email
      from public.customers c
     where not c.is_archived and (c.name ilike v_pat or c.company_name ilike v_pat or c.email ilike v_pat or c.phone ilike v_pat)
     order by c.name limit 8)
  union all (
    select 'site', s.property_id, s.address, concat_ws(' · ', nullif(s.customer_name, ''), nullif(s.matched, ''))
      from public.search_sites(v_q) s
     where not s.is_archived
     limit 8);
end $$;
revoke execute on function public.quick_search(text) from public, anon;
grant execute on function public.quick_search(text) to authenticated;
