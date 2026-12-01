-- Jobs without an estimate: the office makes one from a customer and a site (a service call, a small add-on).
-- Such a job has no estimate, no baseline version and no baseline rows; its tasks are added by hand.

alter table public.jobs
  alter column estimate_id drop not null,
  alter column baseline_version_id drop not null,
  add constraint jobs_estimate_pair check ((estimate_id is null) = (baseline_version_id is null));

-- Same as 20261128030000_jobber_jobs.sql, with `is distinct from` so a job with no estimate can never be given one.
create or replace function private.guard_job_update() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if new.job_number <> old.job_number or new.estimate_id is distinct from old.estimate_id
     or new.baseline_version_id is distinct from old.baseline_version_id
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

-- Same as 20261114140000_job_scope.sql, except a job with no baseline keeps the scope its insert sent.
create or replace function private.stamp_job_scope() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if new.baseline_version_id is not null then
    new.scope_of_work := coalesce((select p.scope from public.proposals p where p.version_id = new.baseline_version_id), '');
  end if;
  return new;
end $$;

-- Same as 20261116040000_stage1_review_fixes.sql, with the estimate and version left joined: a job with no estimate
-- gives one row with every estimate and section column null, as a job with no baseline rows already did.
create or replace function public.job_budget(p_job_id uuid default null)
returns table (job_id uuid, estimate_number int, version_no int, project_title text, section_id uuid, section_name text,
               sort_order float8, is_alternate boolean, labour_hours numeric, material_cost_cents bigint)
language sql stable security definer set search_path = '' as $$
  select j.id, e.estimate_number, v.version_no, p.title, b.section_id, b.section_name, b.sort_order, b.is_alternate,
         b.labour_hours, b.material_cost_cents - b.labour_material_cost_cents
  from public.jobs j
  left join public.estimates e on e.id = j.estimate_id
  left join public.estimate_versions v on v.id = j.baseline_version_id
  left join public.estimates p on p.id = j.project_estimate_id
  left join public.job_baseline b on b.job_id = j.id
  where case when p_job_id is null then j.status = 'active' and (private.is_office() or private.is_supervisor())
             else j.id = p_job_id and (private.is_office() or (private.is_supervisor() and j.status = 'active')) end
  order by j.id, b.sort_order, b.section_id nulls last
$$;

-- The job's number: the typed one, else the linked Jobber job's, else the next. The jobs_jobber_number trigger
-- (20261128030000_jobber_jobs.sql) judges it against Jobber; the exclusion constraints against other LVE jobs.
-- The denormalised columns are filled as create_job fills them; p_details is the crew's scope of work.
create function public.create_job_from_site(p_customer_id uuid, p_property_id uuid, p_title text, p_details text,
                                            p_job_number int default null, p_jobber_job_id text default null)
returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  v_number int;
  v_jobber_customer uuid;
  v_job uuid;
  v_constraint text;
begin
  if not private.is_office() then raise exception 'office only' using errcode = '42501'; end if;
  if not exists (select 1 from public.properties where id = p_property_id and customer_id = p_customer_id) then
    raise exception 'site does not belong to that customer';
  end if;
  if coalesce(btrim(p_title), '') = '' then raise exception 'a job needs a title'; end if;
  if p_jobber_job_id is not null then
    select customer_id, job_number into v_jobber_customer, v_number from public.jobber_jobs where jobber_id = p_jobber_job_id;
    if not found then raise exception 'no such Jobber job'; end if;
    if v_jobber_customer <> p_customer_id then raise exception 'that Jobber job belongs to another customer'; end if;
    if exists (select 1 from public.jobs where jobber_job_id = p_jobber_job_id) then
      raise exception 'that Jobber job already has an LVE job';
    end if;
  end if;
  v_number := coalesce(p_job_number, v_number, public.next_job_number());
  if not (v_number between 1 and 999999) then
    raise exception 'job number must be a whole number from 1 to 999999';
  end if;

  begin
    insert into public.jobs (job_number, title, customer_id, property_id, customer_name, site_address, scope_of_work,
                             pm_id, jobber_job_id)
      select v_number, btrim(p_title), c.id, pr.id, coalesce(nullif(c.company_name, ''), c.name),
             concat_ws(', ', nullif(pr.street1, ''), nullif(pr.street2, ''), nullif(pr.city, ''),
                       nullif(pr.province, ''), nullif(pr.postal_code, '')),
             coalesce(p_details, ''), auth.uid(), p_jobber_job_id
      from public.customers c join public.properties pr on pr.id = p_property_id
      where c.id = p_customer_id
    returning id into v_job;
  exception when unique_violation or exclusion_violation then
    get stacked diagnostics v_constraint = constraint_name;
    if v_constraint = 'jobs_job_number_owner' then raise exception 'job number is already in use'; end if;
    if v_constraint = 'jobs_jobber_job_id_key' then raise exception 'that Jobber job already has an LVE job'; end if;
    raise;
  end;
  return v_job;
end $$;
revoke execute on function public.create_job_from_site(uuid, uuid, text, text, int, text) from public, anon;
grant execute on function public.create_job_from_site(uuid, uuid, text, text, int, text) to authenticated;
