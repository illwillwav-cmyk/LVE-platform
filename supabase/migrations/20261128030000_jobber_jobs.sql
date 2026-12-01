-- Every Jobber job and its notes, stored read-only under its customer and site; LVE jobs can link to a Jobber job and
-- take its number. Nothing here is written by anyone but import_jobber_jobs.

alter table public.jobber_connection
  add column jobs_cursor text null,
  add column jobs_synced_at timestamptz null;

-- Office only: total_cents is money. A tech never reads this table (Tech Wall).
create table public.jobber_jobs (
  id uuid primary key default gen_random_uuid(),
  jobber_id text not null unique,
  job_number int not null unique,
  customer_id uuid not null references public.customers,
  property_id uuid null references public.properties,   -- null when Jobber's job has no site LVE knows
  title text not null default '',
  status text not null default '',
  start_at timestamptz null,
  end_at timestamptz null,
  completed_at timestamptz null,
  total_cents bigint not null default 0,
  instructions text not null default '',
  jobber_url text not null default '',
  jobber_updated_at timestamptz null
);
create index jobber_jobs_customer_id_idx on public.jobber_jobs (customer_id);
create index jobber_jobs_property_id_idx on public.jobber_jobs (property_id);

-- Crew-readable, so no money column, ever. A job's instructions are a note too, jobber_id 'instructions:<job jobber id>'.
create table public.jobber_notes (
  id uuid primary key default gen_random_uuid(),
  jobber_id text not null unique,
  kind text not null check (kind in ('instructions', 'job', 'visit', 'customer')),
  customer_id uuid not null references public.customers,
  property_id uuid null references public.properties,
  jobber_job_id text null references public.jobber_jobs (jobber_id),
  job_number int null,
  body text not null default '',
  author_name text not null default '',
  created_at timestamptz not null,
  jobber_url text not null default '',
  -- a customer note belongs to the customer (every site of it), every other note to a job
  constraint jobber_notes_kind_shape check (
    (kind = 'customer' and property_id is null and jobber_job_id is null and job_number is null)
    or (kind <> 'customer' and jobber_job_id is not null and job_number is not null))
);
create index jobber_notes_property_id_idx on public.jobber_notes (property_id);
create index jobber_notes_customer_id_idx on public.jobber_notes (customer_id) where kind = 'customer';
create index jobber_notes_jobber_job_id_idx on public.jobber_notes (jobber_job_id);

alter table public.jobber_jobs enable row level security;
create policy jobber_jobs_select on public.jobber_jobs for select to authenticated using (private.is_office());

alter table public.jobber_notes enable row level security;
-- A customer note shows wherever the caller can see a job of that customer that has a site (the jobs read is under the
-- caller's own jobs RLS, as in can_see_site). It matches on jobs.customer_id: a tech cannot read properties.
-- A job note whose job has no site stays office-only.
create policy jobber_notes_select on public.jobber_notes for select to authenticated using (
  private.is_office()
  or private.can_see_site(property_id)
  or (kind = 'customer' and exists (select 1 from public.jobs j
                                    where j.customer_id = jobber_notes.customer_id and j.property_id is not null
                                      and private.can_see_site(j.property_id))));

-- R10: read only, for everyone; writes go through import_jobber_jobs alone
revoke all on public.jobber_jobs, public.jobber_notes from anon, authenticated;
grant select on public.jobber_jobs, public.jobber_notes to authenticated;

-- One page of the import, all or nothing (one call is one transaction), keyed by jobber_id so a re-run never duplicates.
-- Security definer: no role may write these tables directly; the office check below is the only door.
--
-- p_jobs: [{ jobber_id, job_number, client_jobber_id, property_jobber_id (or null), title, status, start_at, end_at,
--            completed_at, total_cents, instructions, jobber_url, jobber_updated_at }]   (Jobber ids, never LVE uuids)
-- p_notes: [{ jobber_id, kind ('instructions'|'job'|'visit'|'customer'), job_jobber_id (null for customer),
--             client_jobber_id (customer notes only), body, author_name, created_at, jobber_url }]
--          A job's note takes its customer, site and number from that job (this page's or an earlier one's).
-- A job whose client LVE does not know is skipped, and so are its notes and that client's notes.
-- imported = jobs on the page that are stored (new, changed or unchanged), so a re-run reports the same count.
-- A stored job is rewritten only when Jobber's updatedAt is newer, or its customer or site moved (a later customer sync
-- can find a site that was missing). Notes are rewritten when any field differs.
create function public.import_jobber_jobs(p_jobs jsonb, p_notes jsonb) returns table (imported int)
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_office() then raise exception 'office only' using errcode = '42501'; end if;

  with x as (
    select x.*, c.id as customer_id, p.id as property_id
    from jsonb_to_recordset(coalesce(p_jobs, '[]')) as x(jobber_id text, job_number int, client_jobber_id text,
      property_jobber_id text, title text, status text, start_at timestamptz, end_at timestamptz, completed_at timestamptz,
      total_cents bigint, instructions text, jobber_url text, jobber_updated_at timestamptz)
    join public.customers c on c.jobber_id = x.client_jobber_id
    left join public.properties p on p.jobber_id = x.property_jobber_id and x.property_jobber_id is not null
  ), up as (
    insert into public.jobber_jobs as t (jobber_id, job_number, customer_id, property_id, title, status, start_at, end_at,
                                         completed_at, total_cents, instructions, jobber_url, jobber_updated_at)
      select jobber_id, job_number, customer_id, property_id, coalesce(title, ''), coalesce(status, ''), start_at, end_at,
             completed_at, coalesce(total_cents, 0), coalesce(instructions, ''), coalesce(jobber_url, ''), jobber_updated_at
      from x
    on conflict (jobber_id) do update set job_number = excluded.job_number, customer_id = excluded.customer_id,
      property_id = excluded.property_id, title = excluded.title, status = excluded.status, start_at = excluded.start_at,
      end_at = excluded.end_at, completed_at = excluded.completed_at, total_cents = excluded.total_cents,
      instructions = excluded.instructions, jobber_url = excluded.jobber_url, jobber_updated_at = excluded.jobber_updated_at
    where excluded.jobber_updated_at > t.jobber_updated_at or t.jobber_updated_at is null
       or t.customer_id <> excluded.customer_id or t.property_id is distinct from excluded.property_id
  )
  select count(*)::int into imported from x;

  -- a separate statement, so job notes see the jobs just written
  insert into public.jobber_notes as t (jobber_id, kind, customer_id, property_id, jobber_job_id, job_number, body,
                                        author_name, created_at, jobber_url)
    select n.jobber_id, n.kind, coalesce(j.customer_id, c.id), j.property_id, j.jobber_id, j.job_number,
           coalesce(n.body, ''), coalesce(n.author_name, ''), n.created_at, coalesce(n.jobber_url, '')
    from jsonb_to_recordset(coalesce(p_notes, '[]')) as n(jobber_id text, kind text, job_jobber_id text,
      client_jobber_id text, body text, author_name text, created_at timestamptz, jobber_url text)
    left join public.jobber_jobs j on n.kind <> 'customer' and j.jobber_id = n.job_jobber_id
    left join public.customers c on n.kind = 'customer' and c.jobber_id = n.client_jobber_id
    where j.id is not null or c.id is not null
  on conflict (jobber_id) do update set kind = excluded.kind, customer_id = excluded.customer_id,
    property_id = excluded.property_id, jobber_job_id = excluded.jobber_job_id, job_number = excluded.job_number,
    body = excluded.body, author_name = excluded.author_name, created_at = excluded.created_at, jobber_url = excluded.jobber_url
  where (t.kind, t.customer_id, t.property_id, t.jobber_job_id, t.job_number, t.body, t.author_name, t.created_at, t.jobber_url)
        is distinct from (excluded.kind, excluded.customer_id, excluded.property_id, excluded.jobber_job_id,
                          excluded.job_number, excluded.body, excluded.author_name, excluded.created_at, excluded.jobber_url);
  return next;
end $$;
revoke execute on function public.import_jobber_jobs(jsonb, jsonb) from public, anon;
grant execute on function public.import_jobber_jobs(jsonb, jsonb) to authenticated;

-- The link from an LVE job to its Jobber job. Set only when the job is made (guard_job_update), unique when set.
alter table public.jobs add column jobber_job_id text null unique references public.jobber_jobs (jobber_id);

-- The suggestion for the Job number box: past every LVE and every Jobber number.
create or replace function public.next_job_number() returns int
language plpgsql stable security invoker set search_path = '' as $$
begin
  -- under row-level security a tech's max would cover only their own jobs
  if not private.is_office() then raise exception 'office only' using errcode = '42501'; end if;
  return greatest(1001, (select coalesce(max(job_number), 0) + 1 from public.jobs),
                        (select coalesce(max(job_number), 0) + 1 from public.jobber_jobs));
end $$;

-- May an LVE job take p_number? Linked: only the Jobber job's own number. Unlinked: any number an LVE job already uses
-- (a project's phases, which the exclusion constraints judge), or one no Jobber job holds. Security invoker: only the
-- office inserts jobs, and the office reads jobber_jobs.
create function private.jobber_number_free(p_number int, p_jobber_job_id text) returns boolean
language sql stable security invoker set search_path = '' as $$
  select case when p_jobber_job_id is not null
    then exists (select 1 from public.jobber_jobs where jobber_id = p_jobber_job_id and job_number = p_number)
    else exists (select 1 from public.jobs where job_number = p_number)
         -- a linked Jobber job's number is already an LVE job's, so only an unlinked one can refuse here
         or not exists (select 1 from public.jobber_jobs where job_number = p_number)
  end
$$;
revoke execute on function private.jobber_number_free(int, text) from public, anon;
grant execute on function private.jobber_number_free(int, text) to authenticated;

-- For every writer (create_job, accept_estimate_to_job, a direct office insert).
create function private.check_jobber_number() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare
  v_number int;
begin
  if private.jobber_number_free(new.job_number, new.jobber_job_id) then return new; end if;
  if new.jobber_job_id is not null then
    select job_number into v_number from public.jobber_jobs where jobber_id = new.jobber_job_id;
    if not found then raise exception 'no such Jobber job'; end if;
    raise exception 'job number does not match Jobber job #%', v_number;
  end if;
  raise exception 'job number belongs to Jobber job #%', new.job_number;
end $$;
revoke execute on function private.check_jobber_number() from public, anon;
create trigger jobs_jobber_number before insert on public.jobs
  for each row execute function private.check_jobber_number();

-- Same as 20261115180000_phase_jobs.sql, plus the Jobber link, which never changes after the insert.
create or replace function private.guard_job_update() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if new.job_number <> old.job_number or new.estimate_id <> old.estimate_id
     or new.baseline_version_id <> old.baseline_version_id
     or new.project_estimate_id is distinct from old.project_estimate_id or new.phase_no is distinct from old.phase_no
     or new.jobber_job_id is distinct from old.jobber_job_id then
    raise exception 'job number and baseline cannot change';
  end if;
  -- otherwise cancel, revise, reopen would leave the old baseline under the new version
  if old.status = 'cancelled' and new.status <> 'cancelled' then
    raise exception 'a cancelled job cannot be reopened';
  end if;
  return new;
end $$;
