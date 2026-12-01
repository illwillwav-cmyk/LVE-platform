-- Review fixes for the frozen job budget (job_baseline).
-- 1. Only create_job and approve_change_order write job_baseline. The insert policy stays (both are security invoker,
--    so the office's insert is what they use); a before-insert trigger refuses every insert those two did not flag
--    with the transaction-local setting lve.baseline_write. No security definer function.
-- 3. A payload naming a section twice is refused up front ('each section once'). unique (job_id, section_id) already
--    stopped the insert, but with a bare duplicate-key error.
-- The two bodies are copied from 20261128060000_jobber_job_on_accept.sql and 20261129010000_change_orders.sql with only
-- those lines added; accept_estimate_to_job and accept_project_to_jobs reach the baseline through create_job.
-- Loading job_baseline rows by hand (a data-only restore, COPY or a backfill script) fires the trigger too: run
-- `set local lve.baseline_write = 'on'` in that transaction first. A full dump and restore is fine (triggers come last).
-- Not added: CHECK (cost >= 0) on the cost and hours columns. A deduct line prices negative (lib/pricing.ts), so a
-- deduct change order's section has negative material cost, labour cost and hours; such a check would refuse it.

create function private.guard_job_baseline_insert() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if coalesce(current_setting('lve.baseline_write', true), '') <> 'on' then
    raise exception 'job budget rows come from accepting an estimate or approving a change order' using errcode = '42501';
  end if;
  return new;
end $$;
revoke execute on function private.guard_job_baseline_insert() from public, anon;
create trigger job_baseline_insert_guard before insert on public.job_baseline
  for each row execute function private.guard_job_baseline_insert();

create or replace function public.create_job(p_estimate_id uuid, p_baseline jsonb, p_materials jsonb, p_job_number int default null,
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
  if (select count(section_id) <> count(distinct section_id) from jsonb_to_recordset(p_baseline) as x(section_id uuid)) then
    raise exception 'each section once';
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

  perform set_config('lve.baseline_write', 'on', true);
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
  perform set_config('lve.baseline_write', 'off', true);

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

create or replace function public.approve_change_order(p_estimate_id uuid, p_alternate_ids uuid[], p_value_cents bigint,
                                            p_baseline jsonb, p_materials jsonb, p_approved_by text, p_method text,
                                            p_note text default '')
returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  v_job_id uuid;
  v_job public.jobs;
  v_est public.estimates;
  v_sort float8;
begin
  if not private.is_office() then raise exception 'office only' using errcode = '42501'; end if;
  -- the link never changes, so it is read unlocked
  select change_order_job_id into v_job_id from public.estimates where id = p_estimate_id;
  if v_job_id is null then raise exception 'not a change order'; end if;
  select * into v_job from public.jobs where id = v_job_id for update;
  select * into v_est from public.estimates where id = p_estimate_id for update;
  if v_est.status = 'accepted' or v_est.co_approved_at is not null then raise exception 'change order is approved'; end if;
  if v_job.status <> 'active' then raise exception 'job is not active'; end if;
  if v_est.customer_id is distinct from v_job.customer_id then
    raise exception 'change order customer differs from the job';
  end if;
  if coalesce(btrim(p_approved_by), '') = '' then raise exception 'say who approved the change order'; end if;

  update public.estimates
    set co_approved_by = btrim(p_approved_by), co_approval_method = p_method, co_approval_note = coalesce(p_note, ''),
        co_approved_at = now(), co_recorded_by = auth.uid()
    where id = p_estimate_id;
  perform public.accept_estimate(p_estimate_id, p_alternate_ids, p_value_cents);
  select * into v_est from public.estimates where id = p_estimate_id;

  -- the same three checks as create_job (20261128060000_jobber_job_on_accept.sql)
  if (select count(section_id) <> count(distinct section_id) from jsonb_to_recordset(p_baseline) as x(section_id uuid)) then
    raise exception 'each section once';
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

  select coalesce(max(sort_order), 0) into v_sort from public.job_baseline where job_id = v_job_id;
  perform set_config('lve.baseline_write', 'on', true);
  insert into public.job_baseline (job_id, section_id, section_name, sort_order, is_alternate, material_cost_cents,
                                   labour_cost_cents, overhead_cents, material_sell_cents, labour_sell_cents,
                                   sell_cents, labour_hours, labour_material_cost_cents, labour_material_sell_cents,
                                   change_order_id)
    select v_job_id, s.id, s.name, v_sort + s.sort_order, s.is_alternate, b.material_cost_cents, b.labour_cost_cents,
           b.overhead_cents, b.material_sell_cents, b.labour_sell_cents, b.sell_cents, b.labour_hours,
           coalesce(b.labour_material_cost_cents, 0), coalesce(b.labour_material_sell_cents, 0), p_estimate_id
    from jsonb_to_recordset(p_baseline) as b(section_id uuid, material_cost_cents bigint, labour_cost_cents bigint,
                                             labour_hours numeric, overhead_cents bigint, material_sell_cents bigint,
                                             labour_sell_cents bigint, sell_cents bigint,
                                             labour_material_cost_cents bigint, labour_material_sell_cents bigint)
    join public.estimate_sections s on s.id = b.section_id;
  perform set_config('lve.baseline_write', 'off', true);

  -- tasks sort after every existing task
  insert into public.tasks (job_id, title, section_id, sort_order)
    select v_job_id, 'CO-' || v_est.change_order_no || ': ' || coalesce(nullif(btrim(section_name), ''), 'General'),
           section_id, (select coalesce(max(sort_order), 0) from public.tasks where job_id = v_job_id) + sort_order
    from public.job_baseline where job_id = v_job_id and change_order_id = p_estimate_id;

  insert into public.job_materials (job_id, task_id, item_id, description, manufacturer, part_number, unit,
                                    quantity, sort_order, device_type, cable_kind)
    select v_job_id, t.id, m.item_id, coalesce(m.description, ''), coalesce(i.manufacturer, ''),
           coalesce(i.part_number, ''), coalesce(m.unit, ''), m.quantity, coalesce(m.sort_order, 0),
           m.device_type, m.cable_kind
    from jsonb_to_recordset(p_materials) as m(section_id uuid, item_id uuid, description text, unit text,
                                              quantity numeric, sort_order float8,
                                              device_type public.device_type, cable_kind public.cable_kind)
    join public.tasks t on t.job_id = v_job_id and t.section_id = m.section_id
    left join public.items i on i.id = m.item_id
    where m.device_type is distinct from 'programming_labour';

  return v_job_id;
end $$;
