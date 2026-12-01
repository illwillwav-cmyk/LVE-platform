-- Stage 3: jobs. The tables a tech can read (jobs, tasks, task_assignees, job_materials) hold no money column;
-- the accepted bid's totals are copied once into office-only, insert-only job_baseline.

create type public.job_status as enum ('active', 'complete', 'cancelled');
create type public.task_status as enum ('todo', 'scheduled', 'in_progress', 'blocked', 'review', 'done');
create type public.task_priority as enum ('low', 'normal', 'high', 'urgent');

create table public.jobs (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  -- No sequence: a number is taken by this insert and judged by this constraint alone (see next_job_number).
  job_number int not null,
  constraint jobs_job_number_key unique (job_number),   -- every job, cancelled included
  constraint jobs_job_number_range check (job_number between 1 and 999999),
  estimate_id uuid not null,
  constraint jobs_estimate_id_fkey foreign key (estimate_id) references public.estimates,
  baseline_version_id uuid not null,
  foreign key (baseline_version_id, estimate_id) references public.estimate_versions (id, estimate_id),
  title text not null default '',
  status public.job_status not null default 'active',
  customer_id uuid not null references public.customers,
  property_id uuid null references public.properties,
  customer_name text not null default '',
  site_address text not null default '',
  site_contact text not null default '',
  details text not null default '',
  pm_id uuid null references public.profiles
);
create unique index jobs_one_live_per_estimate on public.jobs (estimate_id) where status <> 'cancelled';

create table public.job_baseline (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  job_id uuid not null references public.jobs on delete cascade,
  section_id uuid not null references public.estimate_sections,
  section_name text not null default '',
  sort_order float8 not null,
  is_alternate boolean not null,
  material_cost_cents bigint not null,
  labour_cost_cents bigint not null,
  overhead_cents bigint not null,
  material_sell_cents bigint not null,
  labour_sell_cents bigint not null,
  sell_cents bigint not null,
  labour_hours numeric(12,4) not null,
  unique (job_id, section_id)
);

create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  job_id uuid not null references public.jobs on delete cascade,
  section_id uuid null references public.estimate_sections,   -- set on a task made from a section
  title text not null check (btrim(title) <> ''),
  description text not null default '',
  status public.task_status not null default 'todo',
  priority public.task_priority not null default 'normal',
  due_date date null,
  sort_order float8 not null default 0,
  created_by uuid null default auth.uid() references public.profiles,
  unique (id, job_id),
  unique (job_id, section_id)
);

create table public.task_assignees (
  task_id uuid not null,
  job_id uuid not null,
  user_id uuid not null references public.profiles on delete cascade,
  created_at timestamptz not null default now(),
  primary key (task_id, user_id),
  -- a row can only name the job its task is on: is_on_job trusts job_id
  foreign key (task_id, job_id) references public.tasks (id, job_id) on delete cascade
);
create index task_assignees_user_id_job_id_idx on public.task_assignees (user_id, job_id);

create table public.job_materials (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  job_id uuid not null references public.jobs on delete cascade,
  task_id uuid null references public.tasks,
  item_id uuid null references public.items,   -- seam: purchase orders
  description text not null default '',
  manufacturer text not null default '',
  part_number text not null default '',
  unit text not null default '',
  quantity numeric(14,4) not null,
  sort_order float8 not null default 0
);
create index job_materials_job_id_idx on public.job_materials (job_id);

-- Who is on a job. All security invoker: each reads under the caller's own row-level security.
create function private.is_on_job(p_job_id uuid) returns boolean
language sql stable security invoker set search_path = '' as $$
  select exists (select 1 from public.task_assignees where job_id = p_job_id and user_id = auth.uid())
$$;
create function private.is_assigned(p_task_id uuid) returns boolean
language sql stable security invoker set search_path = '' as $$
  select exists (select 1 from public.task_assignees where task_id = p_task_id and user_id = auth.uid())
$$;
-- The jobs policy decides; so "on the job" and "a cancelled job is closed to the crew" live in jobs_select only.
create function private.can_see_job(p_job_id uuid) returns boolean
language sql stable security invoker set search_path = '' as $$
  select exists (select 1 from public.jobs where id = p_job_id)
$$;
revoke execute on function private.is_on_job(uuid), private.is_assigned(uuid), private.can_see_job(uuid) from public, anon;
grant execute on function private.is_on_job(uuid), private.is_assigned(uuid), private.can_see_job(uuid) to authenticated;

alter table public.jobs enable row level security;
-- must not call can_see_job: a policy on jobs that reads jobs recurses
create policy jobs_select on public.jobs for select to authenticated
  using (private.is_office() or (status <> 'cancelled' and private.is_on_job(id)));
create policy jobs_insert on public.jobs for insert to authenticated with check (private.is_office());
create policy jobs_update on public.jobs for update to authenticated
  using (private.is_office()) with check (private.is_office());

alter table public.job_baseline enable row level security;
create policy job_baseline_select on public.job_baseline for select to authenticated using (private.is_office());
create policy job_baseline_insert on public.job_baseline for insert to authenticated with check (private.is_office());

alter table public.tasks enable row level security;
create policy tasks_select on public.tasks for select to authenticated
  using (private.is_office() or private.is_assigned(id));
create policy tasks_insert on public.tasks for insert to authenticated with check (private.is_office());
-- tasks_tech_guard limits a tech to the status column
create policy tasks_update on public.tasks for update to authenticated
  using (private.is_office() or private.is_assigned(id)) with check (private.is_office() or private.is_assigned(id));
-- a section's task carries its budget and materials
create policy tasks_delete on public.tasks for delete to authenticated
  using (private.is_office() and section_id is null);

alter table public.task_assignees enable row level security;
create policy task_assignees_select on public.task_assignees for select to authenticated
  using (private.is_office() or user_id = auth.uid());
create policy task_assignees_insert on public.task_assignees for insert to authenticated with check (private.is_office());
create policy task_assignees_delete on public.task_assignees for delete to authenticated using (private.is_office());

alter table public.job_materials enable row level security;
create policy job_materials_select on public.job_materials for select to authenticated
  using (private.is_office() or private.can_see_job(job_id));
create policy job_materials_insert on public.job_materials for insert to authenticated with check (private.is_office());

-- R10: drop default grants (incl. TRUNCATE) before granting what is needed
revoke all on public.jobs, public.job_baseline, public.tasks, public.task_assignees, public.job_materials
  from anon, authenticated;
grant select, insert, update on public.jobs to authenticated;            -- a job is never deleted
grant select, insert on public.job_baseline to authenticated;            -- frozen: no update, no delete, for anyone
grant select, insert, update, delete on public.tasks to authenticated;
grant select, insert, delete on public.task_assignees to authenticated;
grant select, insert on public.job_materials to authenticated;

-- The suggestion for the Job number box. Reads only: a number is taken by the jobs insert and nothing else.
create function public.next_job_number() returns int
language plpgsql stable security invoker set search_path = '' as $$
begin
  -- under row-level security a tech's max would cover only their own jobs
  if not private.is_office() then raise exception 'office only' using errcode = '42501'; end if;
  return (select greatest(1001, coalesce(max(job_number), 0) + 1) from public.jobs);
end $$;

create function public.create_job(p_estimate_id uuid, p_baseline jsonb, p_materials jsonb, p_job_number int default null)
returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  v_est public.estimates;
  v_job uuid;
  v_number int;
  v_constraint text;
begin
  if not private.is_office() then raise exception 'office only' using errcode = '42501'; end if;
  select * into v_est from public.estimates where id = p_estimate_id for update;
  if not found or v_est.is_template then raise exception 'estimate not found'; end if;
  if v_est.status <> 'accepted' then raise exception 'estimate is not accepted'; end if;

  -- jobs_guard keeps a live job on the version it was accepted on, so this is always the right one
  select id into v_job from public.jobs where estimate_id = p_estimate_id and status <> 'cancelled';
  if found then return v_job; end if;

  v_number := coalesce(p_job_number, public.next_job_number());
  if not (v_number between 1 and 999999) then
    raise exception 'job number must be a whole number from 1 to 999999';
  end if;
  if exists (
    with b as (select section_id from jsonb_to_recordset(p_baseline) as x(section_id uuid)),
         a as (select id from public.estimate_sections where version_id = v_est.current_version_id and not is_alternate
               union select unnest(v_est.accepted_alternate_ids))
    (select section_id from b except select id from a) union all (select id from a except select section_id from b)
  ) then
    raise exception 'baseline does not match the accepted sections';
  end if;
  if (select coalesce(sum(sell_cents), 0) from jsonb_to_recordset(p_baseline) as x(sell_cents bigint)) <> v_est.value_cents then
    raise exception 'baseline does not match the accepted value';
  end if;
  if exists (select 1 from jsonb_to_recordset(p_materials) as m(section_id uuid)
             where not exists (select 1 from jsonb_to_recordset(p_baseline) as x(section_id uuid)
                               where x.section_id = m.section_id)) then
    raise exception 'material outside the accepted sections';
  end if;

  -- No "is the number free" check first: two callers can both pass one. The unique constraint is the only judge.
  begin
    insert into public.jobs (job_number, estimate_id, baseline_version_id, title, customer_id, property_id,
                             customer_name, site_address, pm_id)
      select v_number, v_est.id, v_est.current_version_id, v_est.title, v_est.customer_id, v_est.property_id,
             coalesce(nullif(c.company_name, ''), c.name),
             coalesce((select concat_ws(', ', nullif(street1, ''), nullif(street2, ''), nullif(city, ''),
                                        nullif(province, ''), nullif(postal_code, ''))
                       from public.properties where id = v_est.property_id), ''),
             v_est.estimator_id
      from public.customers c where c.id = v_est.customer_id
    returning id into v_job;
  exception when unique_violation then
    get stacked diagnostics v_constraint = constraint_name;
    if v_constraint = 'jobs_job_number_key' then raise exception 'job number is already in use'; end if;
    raise;
  end;

  insert into public.job_baseline (job_id, section_id, section_name, sort_order, is_alternate, material_cost_cents,
                                   labour_cost_cents, overhead_cents, material_sell_cents, labour_sell_cents,
                                   sell_cents, labour_hours)
    select v_job, s.id, s.name, s.sort_order, s.is_alternate, b.material_cost_cents, b.labour_cost_cents,
           b.overhead_cents, b.material_sell_cents, b.labour_sell_cents, b.sell_cents, b.labour_hours
    from jsonb_to_recordset(p_baseline) as b(section_id uuid, material_cost_cents bigint, labour_cost_cents bigint,
                                             labour_hours numeric, overhead_cents bigint, material_sell_cents bigint,
                                             labour_sell_cents bigint, sell_cents bigint)
    join public.estimate_sections s on s.id = b.section_id;

  insert into public.tasks (job_id, title, section_id, sort_order)
    select v_job, coalesce(nullif(btrim(section_name), ''), 'General'), section_id, sort_order
    from public.job_baseline where job_id = v_job;

  insert into public.job_materials (job_id, task_id, item_id, description, manufacturer, part_number, unit,
                                    quantity, sort_order)
    select v_job, t.id, m.item_id, coalesce(m.description, ''), coalesce(i.manufacturer, ''),
           coalesce(i.part_number, ''), coalesce(m.unit, ''), m.quantity, coalesce(m.sort_order, 0)
    from jsonb_to_recordset(p_materials) as m(section_id uuid, item_id uuid, description text, unit text,
                                              quantity numeric, sort_order float8)
    join public.tasks t on t.job_id = v_job and t.section_id = m.section_id
    left join public.items i on i.id = m.item_id;

  return v_job;
end $$;

-- One transaction: if create_job raises (a job number in use included), the acceptance is rolled back.
create function public.accept_estimate_to_job(p_estimate_id uuid, p_alternate_ids uuid[], p_value_cents bigint,
                                              p_baseline jsonb, p_materials jsonb, p_job_number int default null)
returns uuid
language plpgsql security invoker set search_path = '' as $$
begin
  perform public.accept_estimate(p_estimate_id, p_alternate_ids, p_value_cents);
  return public.create_job(p_estimate_id, p_baseline, p_materials, p_job_number);
end $$;

revoke execute on function public.next_job_number(), public.create_job(uuid, jsonb, jsonb, int),
  public.accept_estimate_to_job(uuid, uuid[], bigint, jsonb, jsonb, int) from public, anon;
grant execute on function public.next_job_number(), public.create_job(uuid, jsonb, jsonb, int),
  public.accept_estimate_to_job(uuid, uuid[], bigint, jsonb, jsonb, int) to authenticated;

create function private.guard_job_update() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if new.job_number <> old.job_number or new.estimate_id <> old.estimate_id
     or new.baseline_version_id <> old.baseline_version_id then
    raise exception 'job number and baseline cannot change';
  end if;
  -- otherwise cancel, revise, reopen would leave the old baseline under the new version
  if old.status = 'cancelled' and new.status <> 'cancelled' then
    raise exception 'a cancelled job cannot be reopened';
  end if;
  return new;
end $$;
revoke execute on function private.guard_job_update() from public, anon;
create trigger jobs_guard before update on public.jobs
  for each row execute function private.guard_job_update();

-- While a job is live its estimate stays Accepted (this also stops revise_estimate, which sets Draft).
create function private.guard_estimate_job() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if old.status = 'accepted' and new.status <> 'accepted' then
    if exists (select 1 from public.jobs where estimate_id = old.id and status <> 'cancelled') then
      raise exception 'estimate has a job';
    end if;
  end if;
  return new;
end $$;
revoke execute on function private.guard_estimate_job() from public, anon;
create trigger estimates_job_guard before update on public.estimates
  for each row execute function private.guard_estimate_job();

create function private.guard_task_update() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if not private.is_office() then
    if to_jsonb(new) - 'status' is distinct from to_jsonb(old) - 'status' then
      raise exception 'techs can only change a task''s status' using errcode = '42501';
    end if;
    if old.status = 'done' then
      raise exception 'this task is done' using errcode = '42501';
    end if;
    if new.status not in ('in_progress', 'blocked', 'review') then
      raise exception 'techs can only set In progress, Blocked or Ready for review' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
revoke execute on function private.guard_task_update() from public, anon;
create trigger tasks_tech_guard before update on public.tasks
  for each row execute function private.guard_task_update();
