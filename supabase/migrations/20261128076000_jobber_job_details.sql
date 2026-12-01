-- Office-only Jobber job details (line items, visits, time sheet entries, expenses) and replace-import RPC.
-- Nothing here is writable except through import_jobber_job_details, and a tech never reads any of these tables.

alter table public.jobber_connection
  add column details_cursor int null,
  add column details_synced_at timestamptz null;

-- Kinds Jobber held more of than the capped import fetched (e.g. 'time sheets'), so totals show as partial.
alter table public.jobber_jobs add column details_partial text[] not null default '{}';

create table public.jobber_line_items (
  id uuid primary key default gen_random_uuid(),
  jobber_id text not null unique,
  jobber_job_id text not null references public.jobber_jobs (jobber_id) on delete cascade,
  name text not null default '',
  description text not null default '',
  quantity numeric not null default 0,
  unit_price_cents bigint null,
  total_cents bigint null,
  taxable boolean not null default false,
  sort_order int not null default 0
);
create index jobber_line_items_job_idx on public.jobber_line_items (jobber_job_id, sort_order);

create table public.jobber_visits (
  id uuid primary key default gen_random_uuid(),
  jobber_id text not null unique,
  jobber_job_id text not null references public.jobber_jobs (jobber_id) on delete cascade,
  title text not null default '',
  status text not null default '',
  start_at timestamptz null,
  end_at timestamptz null,
  completed_at timestamptz null,
  assigned_names text[] not null default '{}'
);
create index jobber_visits_job_idx on public.jobber_visits (jobber_job_id);

create table public.jobber_time_entries (
  id uuid primary key default gen_random_uuid(),
  jobber_id text not null unique,
  jobber_job_id text not null references public.jobber_jobs (jobber_id) on delete cascade,
  user_name text not null default '',
  start_at timestamptz null,
  end_at timestamptz null,
  duration_minutes int null,
  note text not null default '',
  visit_jobber_id text null
);
create index jobber_time_entries_job_idx on public.jobber_time_entries (jobber_job_id);

create table public.jobber_expenses (
  id uuid primary key default gen_random_uuid(),
  jobber_id text not null unique,
  jobber_job_id text not null references public.jobber_jobs (jobber_id) on delete cascade,
  title text not null default '',
  description text not null default '',
  total_cents bigint null,
  expense_date timestamptz null,
  entered_by text not null default ''
);
create index jobber_expenses_job_idx on public.jobber_expenses (jobber_job_id);

alter table public.jobber_line_items enable row level security;
alter table public.jobber_visits enable row level security;
alter table public.jobber_time_entries enable row level security;
alter table public.jobber_expenses enable row level security;

create policy jobber_line_items_select on public.jobber_line_items for select to authenticated using (private.is_office());
create policy jobber_visits_select on public.jobber_visits for select to authenticated using (private.is_office());
create policy jobber_time_entries_select on public.jobber_time_entries for select to authenticated using (private.is_office());
create policy jobber_expenses_select on public.jobber_expenses for select to authenticated using (private.is_office());

revoke all on public.jobber_line_items, public.jobber_visits, public.jobber_time_entries, public.jobber_expenses from anon, authenticated;
grant select on public.jobber_line_items, public.jobber_visits, public.jobber_time_entries, public.jobber_expenses to authenticated;

-- Replaces all detail rows for the known Jobber jobs in p_job_ids in one transaction.
-- Jobs not present in public.jobber_jobs are skipped; jobs omitted from p_job_ids keep their existing rows.
-- Security definer: tables are read-only; the office check below is the only write gate.
create function public.import_jobber_job_details(
  p_job_ids text[],
  p_line_items jsonb,
  p_visits jsonb,
  p_time_entries jsonb,
  p_expenses jsonb,
  p_partial jsonb default '{}'  -- { jobber job id: [kind, ...] }
) returns table (jobs int)
language plpgsql security definer set search_path = '' as $$
declare
  v_job_ids text[];
begin
  if not private.is_office() then
    raise exception 'office only' using errcode = '42501';
  end if;

  select coalesce(array_agg(j.jobber_id), '{}')
  into v_job_ids
  from public.jobber_jobs j
  where j.jobber_id = any(coalesce(p_job_ids, '{}'));

  jobs := coalesce(array_length(v_job_ids, 1), 0);
  if jobs = 0 then
    return next;
    return;
  end if;

  update public.jobber_jobs j
     set details_partial = coalesce((select array_agg(k) from jsonb_array_elements_text(
           case when jsonb_typeof(p_partial -> j.jobber_id) = 'array' then p_partial -> j.jobber_id else '[]'::jsonb end) as k), '{}')
   where j.jobber_id = any(v_job_ids);

  delete from public.jobber_line_items where jobber_job_id = any(v_job_ids);
  delete from public.jobber_visits where jobber_job_id = any(v_job_ids);
  delete from public.jobber_time_entries where jobber_job_id = any(v_job_ids);
  delete from public.jobber_expenses where jobber_job_id = any(v_job_ids);

  insert into public.jobber_line_items (
    jobber_id, jobber_job_id, name, description, quantity, unit_price_cents, total_cents, taxable, sort_order
  )
    select distinct on (x.jobber_id)
      x.jobber_id,
      x.jobber_job_id,
      coalesce(x.name, ''),
      coalesce(x.description, ''),
      coalesce(x.quantity, 0),
      x.unit_price_cents,
      x.total_cents,
      coalesce(x.taxable, false),
      coalesce(x.sort_order, 0)
    from jsonb_to_recordset(coalesce(p_line_items, '[]'::jsonb)) as x(
      jobber_id text, jobber_job_id text, name text, description text, quantity numeric,
      unit_price_cents bigint, total_cents bigint, taxable boolean, sort_order int
    )
    where x.jobber_id is not null and x.jobber_id <> ''
      and x.jobber_job_id = any(v_job_ids)
    order by x.jobber_id, coalesce(x.sort_order, 0)
  on conflict (jobber_id) do update set
    jobber_job_id = excluded.jobber_job_id,
    name = excluded.name,
    description = excluded.description,
    quantity = excluded.quantity,
    unit_price_cents = excluded.unit_price_cents,
    total_cents = excluded.total_cents,
    taxable = excluded.taxable,
    sort_order = excluded.sort_order;

  insert into public.jobber_visits (
    jobber_id, jobber_job_id, title, status, start_at, end_at, completed_at, assigned_names
  )
    select distinct on (x.jobber_id)
      x.jobber_id,
      x.jobber_job_id,
      coalesce(x.title, ''),
      coalesce(x.status, ''),
      x.start_at,
      x.end_at,
      x.completed_at,
      coalesce(
        (select array_agg(v) from jsonb_array_elements_text(coalesce(x.assigned_names, '[]'::jsonb)) as v),
        '{}'
      )
    from jsonb_to_recordset(coalesce(p_visits, '[]'::jsonb)) as x(
      jobber_id text, jobber_job_id text, title text, status text,
      start_at timestamptz, end_at timestamptz, completed_at timestamptz, assigned_names jsonb
    )
    where x.jobber_id is not null and x.jobber_id <> ''
      and x.jobber_job_id = any(v_job_ids)
    order by x.jobber_id
  on conflict (jobber_id) do update set
    jobber_job_id = excluded.jobber_job_id,
    title = excluded.title,
    status = excluded.status,
    start_at = excluded.start_at,
    end_at = excluded.end_at,
    completed_at = excluded.completed_at,
    assigned_names = excluded.assigned_names;

  insert into public.jobber_time_entries (
    jobber_id, jobber_job_id, user_name, start_at, end_at, duration_minutes, note, visit_jobber_id
  )
    select distinct on (x.jobber_id)
      x.jobber_id,
      x.jobber_job_id,
      coalesce(x.user_name, ''),
      x.start_at,
      x.end_at,
      x.duration_minutes,
      coalesce(x.note, ''),
      nullif(x.visit_jobber_id, '')
    from jsonb_to_recordset(coalesce(p_time_entries, '[]'::jsonb)) as x(
      jobber_id text, jobber_job_id text, user_name text,
      start_at timestamptz, end_at timestamptz, duration_minutes int, note text, visit_jobber_id text
    )
    where x.jobber_id is not null and x.jobber_id <> ''
      and x.jobber_job_id = any(v_job_ids)
    order by x.jobber_id
  on conflict (jobber_id) do update set
    jobber_job_id = excluded.jobber_job_id,
    user_name = excluded.user_name,
    start_at = excluded.start_at,
    end_at = excluded.end_at,
    duration_minutes = excluded.duration_minutes,
    note = excluded.note,
    visit_jobber_id = excluded.visit_jobber_id;

  insert into public.jobber_expenses (
    jobber_id, jobber_job_id, title, description, total_cents, expense_date, entered_by
  )
    select distinct on (x.jobber_id)
      x.jobber_id,
      x.jobber_job_id,
      coalesce(x.title, ''),
      coalesce(x.description, ''),
      x.total_cents,
      x.expense_date,
      coalesce(x.entered_by, '')
    from jsonb_to_recordset(coalesce(p_expenses, '[]'::jsonb)) as x(
      jobber_id text, jobber_job_id text, title text, description text,
      total_cents bigint, expense_date timestamptz, entered_by text
    )
    where x.jobber_id is not null and x.jobber_id <> ''
      and x.jobber_job_id = any(v_job_ids)
    order by x.jobber_id
  on conflict (jobber_id) do update set
    jobber_job_id = excluded.jobber_job_id,
    title = excluded.title,
    description = excluded.description,
    total_cents = excluded.total_cents,
    expense_date = excluded.expense_date,
    entered_by = excluded.entered_by;

  return next;
end $$;

revoke all on function public.import_jobber_job_details(text[], jsonb, jsonb, jsonb, jsonb, jsonb) from public, anon;
grant execute on function public.import_jobber_job_details(text[], jsonb, jsonb, jsonb, jsonb, jsonb) to authenticated;
