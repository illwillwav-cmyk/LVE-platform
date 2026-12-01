-- Slice 4: a change order (CO) is an estimate linked to a running job. The office records who approved it;
-- approving appends its sections to the job's baseline, tasks and material, and the CO stays Accepted for good.
alter table public.estimates
  add column change_order_job_id uuid null,
  add column change_order_no int null,
  add column co_approved_by text null,
  add column co_approval_method text null check (co_approval_method in ('signed', 'email', 'verbal', 'jobber')),
  add column co_approval_note text not null default '',
  add column co_approved_at timestamptz null,
  add column co_recorded_by uuid null references public.profiles,
  add constraint estimates_change_order_job_fkey foreign key (change_order_job_id) references public.jobs (id),
  add constraint estimates_change_order_link check ((change_order_job_id is null) = (change_order_no is null)),
  add constraint estimates_change_order_kind
    check (change_order_job_id is null or (not is_template and not is_project and parent_estimate_id is null)),
  add constraint estimates_change_order_no_key unique (change_order_job_id, change_order_no),
  add constraint estimates_change_order_approval
    check ((co_approved_at is null) = (co_approved_by is null) and (co_approved_at is null) = (co_approval_method is null));

-- null for the original bid's rows
alter table public.job_baseline add column change_order_id uuid null references public.estimates (id);

create function private.guard_change_order() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and old.change_order_job_id is not null
     and (new.change_order_job_id, new.change_order_no) is distinct from (old.change_order_job_id, old.change_order_no) then
    raise exception 'change order links cannot change';
  end if;
  if new.change_order_job_id is not null and (tg_op = 'INSERT' or old.change_order_job_id is null) then
    if not exists (select 1 from public.jobs where id = new.change_order_job_id and status = 'active') then
      raise exception 'job is not active';
    end if;
    if new.change_order_no is distinct from (select coalesce(max(change_order_no), 0) + 1 from public.estimates
                                             where change_order_job_id = new.change_order_job_id) then
      raise exception 'change order numbers run in order';
    end if;
    if tg_op = 'UPDATE' and old.status <> 'draft' then
      raise exception 'only a draft estimate can become a change order';
    end if;
  end if;
  if tg_op = 'UPDATE' then
    if new.change_order_job_id is not null and new.status = 'accepted' and old.status is distinct from 'accepted'
       and new.co_approved_at is null then
      raise exception 'approve a change order from its job';
    end if;
    if old.change_order_job_id is not null and old.status = 'accepted' and new.status <> 'accepted' then
      raise exception 'change order is approved';
    end if;
    if old.co_approved_at is not null
       and (new.co_approved_by, new.co_approval_method, new.co_approval_note, new.co_approved_at, new.co_recorded_by)
           is distinct from (old.co_approved_by, old.co_approval_method, old.co_approval_note, old.co_approved_at, old.co_recorded_by) then
      raise exception 'change order is approved';
    end if;
  end if;
  return new;
end $$;
revoke execute on function private.guard_change_order() from public, anon;
create trigger estimates_change_order_guard before insert or update on public.estimates
  for each row execute function private.guard_change_order();

-- A CO is Accepted only through approve_change_order, which adds its baseline rows in the same transaction. A direct
-- status update that fakes the approval columns leaves no baseline rows and is refused at commit.
create function private.check_change_order_baseline() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if new.change_order_job_id is not null and new.status = 'accepted'
     and not exists (select 1 from public.job_baseline where change_order_id = new.id) then
    raise exception 'approve a change order from its job';
  end if;
  return null;
end $$;
revoke execute on function private.check_change_order_baseline() from public, anon;
create constraint trigger estimates_change_order_baseline after update on public.estimates
  deferrable initially deferred for each row
  when (new.change_order_job_id is not null and new.status = 'accepted' and old.status is distinct from 'accepted')
  execute function private.check_change_order_baseline();

-- Covers create_job, accept_estimate_to_job and accept_project_to_jobs without copying their bodies.
create function private.guard_job_not_change_order() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if exists (select 1 from public.estimates where id = new.estimate_id and change_order_job_id is not null) then
    raise exception 'a change order is approved on its job';
  end if;
  return new;
end $$;
revoke execute on function private.guard_job_not_change_order() from public, anon;
create trigger jobs_not_change_order before insert on public.jobs
  for each row execute function private.guard_job_not_change_order();

create function public.add_change_order(p_job_id uuid, p_title text, p_source_estimate_id uuid default null) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  v_job public.jobs;
  v_no int;
  v_id uuid;
begin
  if not private.is_office() then raise exception 'office only' using errcode = '42501'; end if;
  select * into v_job from public.jobs where id = p_job_id for update;
  if not found then raise exception 'job not found'; end if;
  if v_job.status <> 'active' then raise exception 'job is not active'; end if;
  -- the job row lock serialises this; estimates are never deleted, so a number is never reused
  select coalesce(max(change_order_no), 0) + 1 into v_no from public.estimates where change_order_job_id = p_job_id;
  if v_no > 99 then raise exception 'a job can have at most 99 change orders'; end if;
  v_id := public.create_estimate(p_title, v_job.customer_id, v_job.property_id, p_source_estimate_id);
  update public.estimates set change_order_job_id = p_job_id, change_order_no = v_no where id = v_id;
  return v_id;
end $$;

-- Returns the job's id. Lock order: the job row, then the CO row.
create function public.approve_change_order(p_estimate_id uuid, p_alternate_ids uuid[], p_value_cents bigint,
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

revoke all on function public.add_change_order(uuid, text, uuid),
  public.approve_change_order(uuid, uuid[], bigint, jsonb, jsonb, text, text, text) from public, anon;
grant execute on function public.add_change_order(uuid, text, uuid),
  public.approve_change_order(uuid, uuid[], bigint, jsonb, jsonb, text, text, text) to authenticated;
