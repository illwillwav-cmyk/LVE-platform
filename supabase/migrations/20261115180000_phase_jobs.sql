-- Stage 3b: a project's phases share one job number (J-1001-1, J-1001-2); a number belongs to one owner for good.
create extension if not exists btree_gist with schema extensions;

-- project_estimate_id and phase_no are set by jobs_phase_stamp from the job's estimate; whatever an insert says is overwritten.
alter table public.jobs
  add column project_estimate_id uuid null,
  add column phase_no int null,
  add column project_key uuid generated always as (coalesce(project_estimate_id, id)) stored,
  add constraint jobs_project_estimate_id_fkey foreign key (project_estimate_id) references public.estimates (id),
  drop constraint jobs_job_number_key,
  -- one number, one owner (a stand-alone job or a project), cancelled jobs included
  add constraint jobs_job_number_owner exclude using gist (job_number with =, project_key with <>),
  -- one project, one number
  add constraint jobs_project_one_number exclude using gist (project_key with =, job_number with <>);
create unique index jobs_one_live_per_phase on public.jobs (job_number, phase_no)
  where status <> 'cancelled' and phase_no is not null;

-- A job's project and phase are its estimate's, for any writer (create_job or a direct office insert). A before-insert
-- trigger runs before project_key is generated and before the exclusion constraints judge the row.
create function private.stamp_job_phase() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  select parent_estimate_id, phase_no into new.project_estimate_id, new.phase_no
    from public.estimates where id = new.estimate_id;
  return new;
end $$;
revoke execute on function private.stamp_job_phase() from public, anon;
create trigger jobs_phase_stamp before insert on public.jobs
  for each row execute function private.stamp_job_phase();

-- Lock order: the project row before any of its phase rows. A phase's parent never changes, so it is read unlocked.
create function private.lock_project_of(p_estimate_id uuid) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  v_project uuid;
begin
  select parent_estimate_id into v_project from public.estimates where id = p_estimate_id;
  if v_project is not null then
    perform 1 from public.estimates where id = v_project for update;
  end if;
  return v_project;
end $$;
revoke execute on function private.lock_project_of(uuid) from public, anon;
grant execute on function private.lock_project_of(uuid) to authenticated;

create or replace function public.create_job(p_estimate_id uuid, p_baseline jsonb, p_materials jsonb, p_job_number int default null)
returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  v_est public.estimates;
  v_job uuid;
  v_number int;
  v_constraint text;
  v_project uuid;
  v_existing int;
begin
  if not private.is_office() then raise exception 'office only' using errcode = '42501'; end if;
  v_project := private.lock_project_of(p_estimate_id);
  select * into v_est from public.estimates where id = p_estimate_id for update;
  if not found or v_est.is_template then raise exception 'estimate not found'; end if;
  if v_est.status <> 'accepted' then raise exception 'estimate is not accepted'; end if;

  -- jobs_guard keeps a live job on the version it was accepted on, so this is always the right one
  select id into v_job from public.jobs where estimate_id = p_estimate_id and status <> 'cancelled';
  if found then return v_job; end if;

  -- a project keeps its number even when every phase job is cancelled
  if v_project is not null then
    select job_number into v_existing from public.jobs where project_estimate_id = v_project limit 1;
  end if;
  if v_existing is not null then
    if p_job_number is not null and p_job_number <> v_existing then
      raise exception 'this project already has a job number';
    end if;
    v_number := v_existing;
  else
    v_number := coalesce(p_job_number, public.next_job_number());
  end if;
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

  -- No "is the number free" check first: two callers can both pass one. The exclusion constraints are the only judge.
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
  exception when unique_violation or exclusion_violation then
    get stacked diagnostics v_constraint = constraint_name;
    if v_constraint = 'jobs_job_number_owner' then raise exception 'job number is already in use'; end if;
    if v_constraint = 'jobs_project_one_number' then raise exception 'this project already has a job number'; end if;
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
create or replace function public.accept_estimate_to_job(p_estimate_id uuid, p_alternate_ids uuid[], p_value_cents bigint,
                                                         p_baseline jsonb, p_materials jsonb, p_job_number int default null)
returns uuid
language plpgsql security invoker set search_path = '' as $$
begin
  perform private.lock_project_of(p_estimate_id);
  perform public.accept_estimate(p_estimate_id, p_alternate_ids, p_value_cents);
  return public.create_job(p_estimate_id, p_baseline, p_materials, p_job_number);
end $$;

-- Every open phase of a project, accepted and made a job, all or none (one transaction).
create function public.accept_project_to_jobs(p_project_id uuid, p_phases jsonb, p_job_number int default null)
returns uuid[]
language plpgsql security invoker set search_path = '' as $$
declare
  v_project public.estimates;
  v_jobs uuid[] := '{}';
  r record;
begin
  if not private.is_office() then raise exception 'office only' using errcode = '42501'; end if;
  select * into v_project from public.estimates where id = p_project_id for update;
  if not found or not v_project.is_project then raise exception 'project not found'; end if;
  if not exists (select 1 from public.estimates where parent_estimate_id = p_project_id
                 and status in ('draft', 'sent', 'viewed')) then
    raise exception 'project has no open phase';
  end if;
  if exists (
    with given as (select estimate_id from jsonb_to_recordset(p_phases) as x(estimate_id uuid)),
         open as (select id from public.estimates where parent_estimate_id = p_project_id
                  and status in ('draft', 'sent', 'viewed'))
    (select estimate_id from given except select id from open) union all (select id from open except select estimate_id from given)
  ) then
    raise exception 'phases do not match the project''s open phases';
  end if;
  if exists (select 1 from public.estimates where parent_estimate_id = p_project_id
             and status in ('draft', 'sent', 'viewed') and customer_id <> v_project.customer_id) then
    raise exception 'a phase has a different customer from the project';
  end if;
  for r in
    select x.estimate_id, x.alternate_ids, x.value_cents, x.baseline, x.materials
    from jsonb_to_recordset(p_phases) as x(estimate_id uuid, alternate_ids uuid[], value_cents bigint, baseline jsonb, materials jsonb)
    join public.estimates e on e.id = x.estimate_id
    order by e.phase_no
  loop
    perform public.accept_estimate(r.estimate_id, coalesce(r.alternate_ids, '{}'), r.value_cents);
    v_jobs := v_jobs || public.create_job(r.estimate_id, r.baseline, r.materials, p_job_number);
  end loop;
  return v_jobs;
end $$;

revoke execute on function public.create_job(uuid, jsonb, jsonb, int),
  public.accept_estimate_to_job(uuid, uuid[], bigint, jsonb, jsonb, int),
  public.accept_project_to_jobs(uuid, jsonb, int) from public, anon;
grant execute on function public.create_job(uuid, jsonb, jsonb, int),
  public.accept_estimate_to_job(uuid, uuid[], bigint, jsonb, jsonb, int),
  public.accept_project_to_jobs(uuid, jsonb, int) to authenticated;

create or replace function private.guard_job_update() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if new.job_number <> old.job_number or new.estimate_id <> old.estimate_id
     or new.baseline_version_id <> old.baseline_version_id
     or new.project_estimate_id is distinct from old.project_estimate_id or new.phase_no is distinct from old.phase_no then
    raise exception 'job number and baseline cannot change';
  end if;
  -- otherwise cancel, revise, reopen would leave the old baseline under the new version
  if old.status = 'cancelled' and new.status <> 'cancelled' then
    raise exception 'a cancelled job cannot be reopened';
  end if;
  return new;
end $$;
revoke execute on function private.guard_job_update() from public, anon;
