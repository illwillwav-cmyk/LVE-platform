-- Same as 20261116010000_device_types.sql, plus the Jobber link: a Jobber job's number becomes the job's number, and the
-- jobs_jobber_number trigger judges the pair. The three callers gain p_jobber_job_id; the old overloads are dropped.
drop function public.accept_project_to_jobs(uuid, jsonb, int);
drop function public.accept_estimate_to_job(uuid, uuid[], bigint, jsonb, jsonb, int);
drop function public.create_job(uuid, jsonb, jsonb, int);

create function public.create_job(p_estimate_id uuid, p_baseline jsonb, p_materials jsonb, p_job_number int default null,
                                   p_jobber_job_id text default null)
returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  v_est public.estimates;
  v_job uuid;
  v_number int;
  v_constraint text;
  v_project uuid;
  v_existing int;
  v_jobber public.jobber_jobs;
begin
  if not private.is_office() then raise exception 'office only' using errcode = '42501'; end if;
  v_project := private.lock_project_of(p_estimate_id);
  select * into v_est from public.estimates where id = p_estimate_id for update;
  if not found or v_est.is_template then raise exception 'estimate not found'; end if;
  if v_est.status <> 'accepted' then raise exception 'estimate is not accepted'; end if;

  -- jobs_guard keeps a live job on the version it was accepted on, so this is always the right one
  select id into v_job from public.jobs where estimate_id = p_estimate_id and status <> 'cancelled';
  if found then return v_job; end if;

  -- a Jobber job links only to its own customer's job, once; its number is the job's unless the caller sent one
  if p_jobber_job_id is not null then
    select * into v_jobber from public.jobber_jobs where jobber_id = p_jobber_job_id;
    if not found then raise exception 'no such Jobber job'; end if;
    if v_jobber.customer_id <> v_est.customer_id then raise exception 'that Jobber job belongs to another customer'; end if;
    if exists (select 1 from public.jobs where jobber_job_id = p_jobber_job_id) then
      raise exception 'that Jobber job already has an LVE job';
    end if;
  end if;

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
    v_number := coalesce(p_job_number, v_jobber.job_number, public.next_job_number());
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
                             customer_name, site_address, pm_id, jobber_job_id)
      select v_number, v_est.id, v_est.current_version_id, v_est.title, v_est.customer_id, v_est.property_id,
             coalesce(nullif(c.company_name, ''), c.name),
             coalesce((select concat_ws(', ', nullif(street1, ''), nullif(street2, ''), nullif(city, ''),
                                        nullif(province, ''), nullif(postal_code, ''))
                       from public.properties where id = v_est.property_id), ''),
             v_est.estimator_id, p_jobber_job_id
      from public.customers c where c.id = v_est.customer_id
    returning id into v_job;
  exception when unique_violation or exclusion_violation then
    get stacked diagnostics v_constraint = constraint_name;
    if v_constraint = 'jobs_job_number_owner' then raise exception 'job number is already in use'; end if;
    if v_constraint = 'jobs_project_one_number' then raise exception 'this project already has a job number'; end if;
    if v_constraint = 'jobs_jobber_job_id_key' then raise exception 'that Jobber job already has an LVE job'; end if;
    raise;
  end;

  insert into public.job_baseline (job_id, section_id, section_name, sort_order, is_alternate, material_cost_cents,
                                   labour_cost_cents, overhead_cents, material_sell_cents, labour_sell_cents,
                                   sell_cents, labour_hours, labour_material_cost_cents, labour_material_sell_cents)
    select v_job, s.id, s.name, s.sort_order, s.is_alternate, b.material_cost_cents, b.labour_cost_cents,
           b.overhead_cents, b.material_sell_cents, b.labour_sell_cents, b.sell_cents, b.labour_hours,
           coalesce(b.labour_material_cost_cents, 0), coalesce(b.labour_material_sell_cents, 0)
    from jsonb_to_recordset(p_baseline) as b(section_id uuid, material_cost_cents bigint, labour_cost_cents bigint,
                                             labour_hours numeric, overhead_cents bigint, material_sell_cents bigint,
                                             labour_sell_cents bigint, sell_cents bigint,
                                             labour_material_cost_cents bigint, labour_material_sell_cents bigint)
    join public.estimate_sections s on s.id = b.section_id;

  insert into public.tasks (job_id, title, section_id, sort_order)
    select v_job, coalesce(nullif(btrim(section_name), ''), 'General'), section_id, sort_order
    from public.job_baseline where job_id = v_job;

  insert into public.job_materials (job_id, task_id, item_id, description, manufacturer, part_number, unit,
                                    quantity, sort_order, device_type, cable_kind)
    select v_job, t.id, m.item_id, coalesce(m.description, ''), coalesce(i.manufacturer, ''),
           coalesce(i.part_number, ''), coalesce(m.unit, ''), m.quantity, coalesce(m.sort_order, 0),
           m.device_type, m.cable_kind
    from jsonb_to_recordset(p_materials) as m(section_id uuid, item_id uuid, description text, unit text,
                                              quantity numeric, sort_order float8,
                                              device_type public.device_type, cable_kind public.cable_kind)
    join public.tasks t on t.job_id = v_job and t.section_id = m.section_id
    left join public.items i on i.id = m.item_id
    where m.device_type is distinct from 'programming_labour';

  return v_job;
end $$;

create function public.accept_estimate_to_job(p_estimate_id uuid, p_alternate_ids uuid[], p_value_cents bigint,
                                              p_baseline jsonb, p_materials jsonb, p_job_number int default null,
                                              p_jobber_job_id text default null)
returns uuid
language plpgsql security invoker set search_path = '' as $$
begin
  perform private.lock_project_of(p_estimate_id);
  perform public.accept_estimate(p_estimate_id, p_alternate_ids, p_value_cents);
  return public.create_job(p_estimate_id, p_baseline, p_materials, p_job_number, p_jobber_job_id);
end $$;

-- A Jobber job links to the first phase only (one Jobber job, one LVE job); the rest share its number.
create function public.accept_project_to_jobs(p_project_id uuid, p_phases jsonb, p_job_number int default null,
                                              p_jobber_job_id text default null)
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
    v_jobs := v_jobs || public.create_job(r.estimate_id, r.baseline, r.materials, p_job_number,
      case when cardinality(v_jobs) = 0 then p_jobber_job_id end);
  end loop;
  return v_jobs;
end $$;


revoke execute on function public.create_job(uuid, jsonb, jsonb, int, text),
  public.accept_estimate_to_job(uuid, uuid[], bigint, jsonb, jsonb, int, text),
  public.accept_project_to_jobs(uuid, jsonb, int, text) from public, anon;
grant execute on function public.create_job(uuid, jsonb, jsonb, int, text),
  public.accept_estimate_to_job(uuid, uuid[], bigint, jsonb, jsonb, int, text),
  public.accept_project_to_jobs(uuid, jsonb, int, text) to authenticated;
