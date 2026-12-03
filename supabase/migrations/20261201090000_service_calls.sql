-- Service and warranty calls, first part (spec 2026-12-01-lve-service-warranty-calls-design.md, slice 8 calls only;
-- agreements and monitoring come later). A service call is a jobs row with kind 'service' and no estimate, so the
-- schedule, check-in, problems, photos and the tech app work unchanged. No new column carries money: a billing word,
-- a device and the install job it is a warranty call for.

create type public.job_kind as enum ('install', 'service');

alter table public.jobs
  add column kind public.job_kind not null default 'install',
  -- warranty and no_charge never show in To invoice; covered is for agreement visits (the later part)
  add column service_billing text null check (service_billing in ('to_invoice', 'covered', 'warranty', 'no_charge', 'invoiced')),
  add column device_id uuid null,
  add column warranty_of_job_id uuid null references public.jobs,
  add constraint jobs_kind_shape check (
    (kind = 'install' and service_billing is null and device_id is null and warranty_of_job_id is null)
    or (kind = 'service' and estimate_id is null and service_billing is not null)),
  add constraint jobs_device_needs_site check (device_id is null or property_id is not null),
  -- the device is at the job's site; deleting the device only drops the link
  add constraint jobs_device_site foreign key (device_id, property_id) references public.devices (id, property_id)
    on delete set null (device_id);
create index jobs_device_id_idx on public.jobs (device_id) where device_id is not null;
create index jobs_warranty_of_job_id_idx on public.jobs (warranty_of_job_id) where warranty_of_job_id is not null;

-- The warranty job is an install job at the same site.
create function private.check_warranty_job() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if new.warranty_of_job_id is not null and not exists (
       select 1 from public.jobs w
       where w.id = new.warranty_of_job_id and w.kind = 'install' and w.property_id = new.property_id) then
    raise exception 'that install job is not at this site' using errcode = '23514';
  end if;
  return new;
end $$;
revoke execute on function private.check_warranty_job() from public, anon;
create trigger jobs_warranty_job before insert or update of warranty_of_job_id, property_id on public.jobs
  for each row execute function private.check_warranty_job();

-- Same as 20261129030000_closeout.sql, plus: a job never changes kind, and the closeout rules (warranty start,
-- checklist) are for install jobs only. A service job completes straight from its Status box.
create or replace function private.guard_job_update() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if new.job_number <> old.job_number or new.estimate_id is distinct from old.estimate_id
     or new.baseline_version_id is distinct from old.baseline_version_id
     or new.project_estimate_id is distinct from old.project_estimate_id or new.phase_no is distinct from old.phase_no
     or new.jobber_job_id is distinct from old.jobber_job_id then
    raise exception 'job number and baseline cannot change';
  end if;
  if new.kind is distinct from old.kind then
    raise exception 'a job cannot change between install and service';
  end if;
  -- otherwise cancel, revise, reopen would leave the old baseline under the new version
  if old.status = 'cancelled' and new.status <> 'cancelled' then
    raise exception 'a cancelled job cannot be reopened';
  end if;
  if new.status = 'complete' and old.status <> 'complete' then
    if new.kind = 'install' then
      if new.warranty_start is null then
        raise exception 'set the warranty start first';
      end if;
      if not private.closeout_ready(new.id) then
        raise exception 'finish the closeout checklist first';
      end if;
    end if;
    new.completed_at := now();
    new.completed_by := auth.uid();
  elsif new.status <> 'complete' then
    new.completed_at := null;
    new.completed_by := null;
  else
    -- jobs completed before closeout existed have no warranty start; once one is set it stays
    if old.warranty_start is not null and new.warranty_start is null then
      raise exception 'a complete job keeps its warranty start';
    end if;
    new.completed_at := old.completed_at;
    new.completed_by := old.completed_by;
  end if;
  return new;
end $$;

-- Take a call: the office or a supervisor. Security definer because a supervisor may not insert into jobs
-- (jobs_insert is office-only, and stays so), and the next number and the Jobber number trigger must see every
-- job and Jobber job, which a supervisor's row-level security hides. It writes only a service job: no estimate,
-- no money, the number next_job_number would give. Warranty is the caller's tick (LVE suggests it from the dates).
create function public.create_service_call(p_customer_id uuid, p_property_id uuid, p_title text, p_details text default '',
                                           p_device_id uuid default null, p_warranty boolean default false,
                                           p_warranty_of_job_id uuid default null)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_job uuid;
  v_constraint text;
begin
  if not (private.is_office() or private.is_supervisor()) then
    raise exception 'only the office or a supervisor takes a call' using errcode = '42501';
  end if;
  if coalesce(btrim(p_title), '') = '' then
    raise exception 'say what the call is about' using errcode = '23514';
  end if;
  if not exists (select 1 from public.properties where id = p_property_id and customer_id = p_customer_id) then
    raise exception 'that site is not this customer''s' using errcode = '23514';
  end if;
  if p_device_id is not null and not exists (select 1 from public.devices where id = p_device_id and property_id = p_property_id) then
    raise exception 'that device is not at this site' using errcode = '23514';
  end if;
  -- Two calls taken at the same moment compute the same next number; the second one's insert hits
  -- jobs_job_number_owner. Its retry reads the number the other call took and goes one past it.
  for v_try in 1..2 loop
    begin
      insert into public.jobs (job_number, title, customer_id, property_id, customer_name, site_address, details, pm_id,
                               kind, service_billing, device_id, warranty_of_job_id)
        -- next_job_number's rule, inline: that function refuses anyone but the office
        select greatest(1001, (select coalesce(max(job_number), 0) + 1 from public.jobs),
                              (select coalesce(max(job_number), 0) + 1 from public.jobber_jobs)), btrim(p_title), c.id, pr.id, coalesce(nullif(c.company_name, ''), c.name),
               concat_ws(', ', nullif(pr.street1, ''), nullif(pr.street2, ''), nullif(pr.city, ''),
                         nullif(pr.province, ''), nullif(pr.postal_code, '')),
               coalesce(p_details, ''), case when private.is_office() then auth.uid() end,
               'service', case when p_warranty then 'warranty' else 'to_invoice' end, p_device_id,
               case when p_warranty then p_warranty_of_job_id end
        from public.customers c join public.properties pr on pr.id = p_property_id
        where c.id = p_customer_id
      returning id into v_job;
      return v_job;
    exception when exclusion_violation then
      get stacked diagnostics v_constraint = constraint_name;
      if v_constraint is distinct from 'jobs_job_number_owner' then raise; end if;
    end;
  end loop;
  raise exception 'Another call took that number just now. Try again.' using errcode = '23P01';
end $$;
revoke execute on function public.create_service_call(uuid, uuid, text, text, uuid, boolean, uuid) from public, anon;
grant execute on function public.create_service_call(uuid, uuid, text, text, uuid, boolean, uuid) to authenticated;

-- What the New service call dialog needs to suggest Warranty: the site's active devices (with their warranty dates)
-- and its completed install jobs (with their warranty start). Security definer because a supervisor reads a
-- site's devices only while leading an active job there, and never reads a complete job. No money: dates, labels
-- and job numbers only. The decision itself is lib/service-calls.ts (serviceWarranty).
create function public.service_call_site(p_property_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (private.is_office() or private.is_supervisor()) then
    raise exception 'only the office or a supervisor takes a call' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'devices', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', d.id, 'label', d.label, 'location', d.location, 'device_type', d.device_type,
               'warranty_ends', d.warranty_ends, 'installed_on', d.installed_on, 'item_warranty_months', i.warranty_months,
               'install_job_id', (select j.id from public.jobs j where j.id = d.job_id and j.kind = 'install'))
             order by d.label, d.location, d.id)
      from public.devices d left join public.items i on i.id = d.item_id
      where d.property_id = p_property_id and d.status = 'active'), '[]'::jsonb),
    'install_jobs', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', j.id, 'job_number', j.job_number, 'phase_no', j.phase_no, 'status', j.status, 'completed_at', j.completed_at,
               'warranty_start', j.warranty_start, 'warranty_months', j.warranty_months)
             order by j.completed_at desc nulls last, j.id)
      from public.jobs j
      where j.property_id = p_property_id and j.kind = 'install' and j.status <> 'cancelled'), '[]'::jsonb));
end $$;
revoke execute on function public.service_call_site(uuid) from public, anon;
grant execute on function public.service_call_site(uuid) to authenticated;

-- Completing a service call about a device writes Serviced into that device's history. Only the office completes
-- a job (jobs_update), and device_events_insert lets the office add any kind.
create function private.service_job_serviced() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  insert into public.device_events (device_id, job_id, kind, body)
    values (new.device_id, new.id, 'serviced', 'Service call J-' || new.job_number || ': ' || new.title);
  return null;
end $$;
revoke execute on function private.service_job_serviced() from public, anon;
create trigger jobs_serviced after update of status on public.jobs
  for each row when (new.kind = 'service' and new.device_id is not null and new.status = 'complete' and old.status <> 'complete')
  execute function private.service_job_serviced();

-- The bell: "Call assigned to you" when someone puts a tech on a service call's visit (push comes with the alerts area).
alter type public.notification_kind add value 'call_assigned';
create function private.notify_call_assigned() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if new.user_id is distinct from auth.uid()
     and exists (select 1 from public.jobs j where j.id = new.job_id and j.kind = 'service') then
    insert into public.notifications (recipient_id, kind, job_id) values (new.user_id, 'call_assigned', new.job_id);
  end if;
  return null;
end $$;
revoke execute on function private.notify_call_assigned() from public, anon;
create trigger job_schedule_assignees_call_assigned after insert on public.job_schedule_assignees
  for each row execute function private.notify_call_assigned();
