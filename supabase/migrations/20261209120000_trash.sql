-- Trash (Dec 16): the office deletes estimates, jobs, customers, sites, job walks, meeting reports and POs to a
-- Trash and can restore them. Nothing is erased. A trashed record and what belongs to it (every table with a
-- non-"set null" foreign key to it: a job's tasks, time, POs, files...) drop out of every read through the row rules,
-- so no query in the app changes; restore puts it all back as it was. Spec: docs/superpowers/specs/2026-12-16-lve-trash-design.md

create table private.trash (
  kind text not null check (kind in ('estimate', 'job', 'customer', 'site', 'walk', 'meeting_report', 'purchase_order')),
  record_id uuid not null,
  label text not null,
  deleted_by uuid references auth.users (id) on delete set null,
  deleted_at timestamptz not null default now(),
  primary key (kind, record_id)
);
alter table private.trash enable row level security; -- read only through the functions below

-- The kinds and their tables, in one place.
create function private.trash_table(p_kind text) returns regclass language sql immutable set search_path = '' as $$
  select case p_kind when 'estimate' then 'public.estimates' when 'job' then 'public.jobs' when 'customer' then 'public.customers'
    when 'site' then 'public.properties' when 'walk' then 'public.job_walks' when 'meeting_report' then 'public.meeting_reports'
    when 'purchase_order' then 'public.job_purchase_orders' end::regclass
$$;

-- The row rules ask "not in (select private.trashed('job'))": one hashed list per statement, not a lookup per row.
create function private.trashed(p_kind text) returns setof uuid language sql stable security definer set search_path = '' as $$
  select record_id from private.trash where kind = p_kind
$$;
revoke all on function private.trashed(text) from public, anon;
grant execute on function private.trashed(text) to authenticated;

-- Foreign keys that make a row belong to a trashable record (set-null ones are only references and stay visible).
create function private.trash_links() returns table (child regclass, col name, kind text) language sql stable set search_path = '' as $$
  select c.conrelid::regclass, a.attname, k.kind
    from pg_constraint c
    join (values ('estimate'), ('job'), ('customer'), ('site'), ('walk'), ('meeting_report'), ('purchase_order')) k (kind)
      on private.trash_table(k.kind) = c.confrelid
    join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
    join pg_class r on r.oid = c.conrelid
    join pg_namespace n on n.oid = r.relnamespace
   where c.contype = 'f' and cardinality(c.conkey) = 1 and c.confdeltype <> 'n' and n.nspname = 'public'
$$;

-- Every read rule on the trashable tables and on what belongs to them gets the filter.
do $$
declare
  r record;
  cond text;
begin
  perform set_config('search_path', 'public, pg_catalog', true);
  for r in
    select p.tablename, p.policyname, p.qual, string_agg(x.cond, ' AND ' order by x.cond) as conds
      from pg_policies p
      join (
        select private.trash_table(k.kind) as tbl, format('(id NOT IN (SELECT private.trashed(%L)))', k.kind) as cond
          from (values ('estimate'), ('job'), ('customer'), ('site'), ('walk'), ('meeting_report'), ('purchase_order')) k (kind)
        union all
        select l.child, format('((%1$I IS NULL) OR (%1$I NOT IN (SELECT private.trashed(%2$L))))', l.col, l.kind)
          from private.trash_links() l
      ) x on x.tbl = to_regclass(format('%I.%I', p.schemaname, p.tablename)) -- to_regclass: storage.objects etc. never error
     where p.schemaname = 'public' and p.cmd in ('SELECT', 'ALL') and p.qual is not null
     group by p.tablename, p.policyname, p.qual
  loop
    execute format('alter policy %I on public.%I using ((%s) AND %s)', r.policyname, r.tablename, r.qual, r.conds);
  end loop;
end $$;

-- sees_job is jobs_select's copy for definer callers; a trashed job is not seen there either.
create or replace function private.sees_job(p_job_id uuid) returns boolean language sql stable set search_path = '' as $$
  select exists (select 1 from public.jobs j where j.id = p_job_id
                 and j.id not in (select private.trashed('job'))
                 and (private.is_office() or (j.status = 'active' and private.is_supervisor())
                      or (j.status <> 'cancelled' and private.is_on_job(j.id))))
$$;

-- "1 estimate, 2 jobs and 1 site"
create function private.trash_counts(p_parts text[]) returns text language sql immutable set search_path = '' as $$
  select case when cardinality(p) = 1 then p[1] else array_to_string(p[1:cardinality(p) - 1], ', ') || ' and ' || p[cardinality(p)] end
    from (select array_remove(p_parts, null) as p) s
$$;
create function private.trash_n(n bigint, word text) returns text language sql immutable set search_path = '' as $$
  select case when n = 0 then null when n = 1 then '1 ' || word else n || ' ' || word || 's' end
$$;

create function public.trash_record(p_kind text, p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_label text;
  v_job text;
  n_est bigint; n_job bigint; n_site bigint;
begin
  if not private.is_office() then raise exception 'Only the office can delete records' using errcode = '42501'; end if;
  if private.trash_table(p_kind) is null then raise exception 'Unknown kind %', p_kind using errcode = '22023'; end if;
  if exists (select 1 from private.trash where kind = p_kind and record_id = p_id) then
    raise exception 'That is already in the Trash' using errcode = 'P0002';
  end if;

  v_label := case p_kind
    when 'estimate' then (select concat_ws(' · ', 'E-' || e.estimate_number, e.title) from public.estimates e where e.id = p_id and not e.is_template)
    when 'job' then (select concat_ws(' · ', 'J-' || j.job_number || coalesce('-' || j.phase_no, ''), j.title) from public.jobs j where j.id = p_id)
    when 'customer' then (select coalesce(nullif(c.company_name, ''), c.name) from public.customers c where c.id = p_id)
    when 'site' then (select coalesce(nullif(s.name, ''), concat_ws(', ', nullif(s.street1, ''), nullif(s.city, ''))) from public.properties s where s.id = p_id)
    when 'walk' then (select coalesce(nullif(w.title, ''), w.site_address, 'Job walk') from public.job_walks w where w.id = p_id)
    when 'meeting_report' then (select m.report || ' · ' || m.report_date from public.meeting_reports m where m.id = p_id)
    when 'purchase_order' then (select concat_ws(' · ', 'PO ' || po.po_number, po.vendor_name) from public.job_purchase_orders po where po.id = p_id)
  end;
  if v_label is null then raise exception 'Not found' using errcode = 'P0002'; end if;

  -- A customer, site or estimate goes only once what is under it has gone.
  if p_kind in ('customer', 'site') then
    select count(*) into n_est from public.estimates e
     where (case p_kind when 'customer' then e.customer_id else e.property_id end) = p_id and not e.is_template
       and e.id not in (select private.trashed('estimate'));
    select count(*) into n_job from public.jobs j
     where (case p_kind when 'customer' then j.customer_id else j.property_id end) = p_id and j.id not in (select private.trashed('job'));
    n_site := case when p_kind = 'customer' then (select count(*) from public.properties s
      where s.customer_id = p_id and s.id not in (select private.trashed('site'))) else 0 end;
    if n_est + n_job + n_site > 0 then
      raise exception '% still has %. Delete those first.', v_label,
        private.trash_counts(array[private.trash_n(n_est, 'estimate'), private.trash_n(n_job, 'job'), private.trash_n(n_site, 'site')]);
    end if;
  elsif p_kind = 'estimate' then
    select 'J-' || j.job_number || coalesce('-' || j.phase_no, '') into v_job from public.jobs j
     where j.estimate_id = p_id and j.id not in (select private.trashed('job')) limit 1;
    if v_job is not null then
      raise exception '% has job %. Delete the job first.', (select e.title from public.estimates e where e.id = p_id), v_job;
    end if;
  end if;

  insert into private.trash (kind, record_id, label, deleted_by) values (p_kind, p_id, v_label, auth.uid());
end $$;

create function public.restore_record(p_kind text, p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  l record;
  v_parent uuid;
begin
  if not private.is_office() then raise exception 'Only the office can restore records' using errcode = '42501'; end if;
  if not exists (select 1 from private.trash where kind = p_kind and record_id = p_id) then
    raise exception 'That is not in the Trash' using errcode = 'P0002';
  end if;
  -- It would stay hidden under a parent that is still in the Trash.
  -- nearest parent first: a job names its estimate before its customer
  for l in select * from private.trash_links() where child = private.trash_table(p_kind)
            order by array_position(array['purchase_order', 'job', 'walk', 'meeting_report', 'estimate', 'site', 'customer'], kind) loop
    execute format('select %I from %s where id = $1', l.col, l.child) into v_parent using p_id;
    if v_parent is not null and exists (select 1 from private.trash where kind = l.kind and record_id = v_parent) then
      raise exception 'Restore % first.', (select t.label from private.trash t where t.kind = l.kind and t.record_id = v_parent);
    end if;
  end loop;
  delete from private.trash where kind = p_kind and record_id = p_id;
end $$;

create function public.trash_list()
returns table (kind text, record_id uuid, label text, deleted_by uuid, deleted_by_name text, deleted_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select t.kind, t.record_id, t.label, t.deleted_by, p.full_name, t.deleted_at
    from private.trash t left join public.profiles p on p.id = t.deleted_by
   where private.is_office()
   order by t.deleted_at desc
$$;

revoke all on function public.trash_record(text, uuid), public.restore_record(text, uuid), public.trash_list() from public, anon;
grant execute on function public.trash_record(text, uuid), public.restore_record(text, uuid), public.trash_list() to authenticated;

-- Definer reads that skip the row rules: the Sites list, a job's other jobs at its site, and clock-in by job number.
CREATE OR REPLACE FUNCTION public.site_summaries()
 RETURNS json
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not private.is_office() then
    return '[]'::json;
  end if;
  return (
    with pts as (
      select j.property_id, te.checkin_lat as lat, te.checkin_lng as lng
      from public.time_entries te
      join public.jobs j on j.id = te.job_id
      where j.property_id is not null and te.checkin_lat is not null and te.checkin_lng is not null
    ), centre as (
      -- the median, not the mean: one fix 5 km out would drag a mean past 1 km from the good ones
      select property_id,
             percentile_cont(0.5) within group (order by lat) as lat,
             percentile_cont(0.5) within group (order by lng) as lng,
             count(*)::int as n
      from pts group by property_id
    ), pin as (
      select p.property_id, avg(p.lat) as lat, avg(p.lng) as lng
      from pts p join centre c using (property_id)
      -- haversine, metres
      where 2 * 6371000 * asin(least(1, sqrt(
              power(sin(radians(p.lat - c.lat) / 2), 2)
              + cos(radians(c.lat)) * cos(radians(p.lat)) * power(sin(radians(p.lng - c.lng) / 2), 2)))) <= 1000
      group by p.property_id
    ), job_stats as (
      select j.property_id,
             count(*) filter (where j.status = 'active')::int as open_jobs,
             max((j.created_at at time zone 'America/Phoenix')::date) as last_job_on
      from public.jobs j where j.property_id is not null and j.id not in (select private.trashed('job')) group by j.property_id
    ), device_stats as (
      select d.property_id,
             count(*)::int as device_count,
             count(*) filter (where d.warranty_ends >= (now() at time zone 'America/Phoenix')::date)::int as warranty_devices
      from public.devices d where d.status = 'active' group by d.property_id
    )
    select coalesce(json_agg(s order by s.id), '[]'::json)
    from (
      select p.id, p.name, p.street1, p.city, p.province, p.postal_code, p.customer_id,
             coalesce(nullif(c.company_name, ''), c.name) as customer_name,
             coalesce(js.open_jobs, 0) as open_jobs,
             js.last_job_on,
             coalesce(ds.device_count, 0) as device_count,
             coalesce(ds.warranty_devices, 0) as warranty_devices,
             pin.lat as pin_lat,
             pin.lng as pin_lng,
             coalesce(centre.n, 0) as checkins
      from public.properties p
      join public.customers c on c.id = p.customer_id
      left join job_stats js on js.property_id = p.id
      left join device_stats ds on ds.property_id = p.id
      left join pin on pin.property_id = p.id
      left join centre on centre.property_id = p.id
      where not p.is_archived and p.id not in (select private.trashed('site'))
    ) s
  );
end;
$function$;
CREATE OR REPLACE FUNCTION public.site_other_jobs(p_job_id uuid)
 RETURNS TABLE(id uuid, job_number integer, phase_no integer, title text, status job_status)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select o.id, o.job_number, o.phase_no, o.title, o.status
  from public.jobs j
  join public.jobs o on o.property_id = j.property_id and o.id <> j.id and o.status <> 'cancelled' and o.id not in (select private.trashed('job'))
  where j.id = p_job_id and (private.is_office() or private.sees_job(p_job_id))
  order by o.job_number desc, o.phase_no nulls first
$function$;
CREATE OR REPLACE FUNCTION public.clock_in_by_job_number(p_entry_id uuid, p_job_input text, p_lat double precision DEFAULT NULL::double precision, p_lng double precision DEFAULT NULL::double precision, p_accuracy_m double precision DEFAULT NULL::double precision, p_location_status text DEFAULT 'unavailable'::text)
 RETURNS time_entries
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := auth.uid();
  v_clean text := upper(regexp_replace(btrim(coalesce(p_job_input, '')), '^J-?', '', 'i'));
  v_match text[];
  v_job_num int;
  v_phase int;
  v_job public.jobs%rowtype;
  v_entry public.time_entries%rowtype;
  v_status text := case
    when p_lat is not null and p_lng is not null then 'ok'
    when p_location_status in ('denied', 'unavailable', 'timeout') then p_location_status
    else 'unavailable'
  end;
begin
  if v_uid is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  -- Reject removed/banned users
  if not exists (
    select 1 from public.profiles p join auth.users u on u.id = p.id
    where p.id = v_uid and (u.banned_until is null or u.banned_until <= now())
  ) then
    raise exception 'no access' using errcode = '42501';
  end if;

  v_match := regexp_match(v_clean, '^([0-9]{1,6})(?:-([0-9]{1,3}))?$');
  if v_match is null then
    raise exception 'Enter a valid job number (e.g. 1001 or J-1001).' using errcode = '22023';
  end if;
  v_job_num := v_match[1]::int;
  v_phase := case when v_match[2] is not null then v_match[2]::int else null end;

  if v_phase is not null then
    select * into v_job from public.jobs where job_number = v_job_num and phase_no = v_phase limit 1;
  else
    select * into v_job from public.jobs where job_number = v_job_num and phase_no is null limit 1;
    if not found then
      -- If only one active phase exists for that job number, match it; if multiple phases exist, ask for phase
      if (select count(*) from public.jobs where job_number = v_job_num and status = 'active') = 1 then
        select * into v_job from public.jobs where job_number = v_job_num and status = 'active' limit 1;
      elsif (select count(*) from public.jobs where job_number = v_job_num and status = 'active') > 1 then
        raise exception 'Job J-% has multiple active phases. Enter the phase (e.g. J-%-1).', v_job_num, v_job_num using errcode = '22023';
      else
        select * into v_job from public.jobs where job_number = v_job_num order by phase_no nulls first limit 1;
      end if;
    end if;
  end if;

  if not found or v_job.id in (select private.trashed('job')) then
    raise exception 'Job % was not found.', upper(btrim(p_job_input)) using errcode = 'P0002';
  end if;
  if v_job.status = 'complete' then
    raise exception 'Job J-% is already completed.', v_job_num using errcode = '42501';
  end if;
  if v_job.status = 'cancelled' then
    raise exception 'Job J-% is cancelled.', v_job_num using errcode = '42501';
  end if;

  insert into public.time_entries (
    id, job_id, user_id, user_name, started_at, ended_at,
    checkin_lat, checkin_lng, checkin_accuracy_m, checkin_location_status
  )
  values (
    coalesce(p_entry_id, gen_random_uuid()),
    v_job.id,
    v_uid,
    coalesce((select full_name from public.profiles where id = v_uid), ''),
    clock_timestamp(),
    null,
    p_lat,
    p_lng,
    p_accuracy_m,
    v_status
  )
  returning * into v_entry;

  return v_entry;
end $function$;
