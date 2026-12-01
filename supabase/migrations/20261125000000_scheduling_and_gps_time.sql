-- Crew & Job Scheduling, GPS Clock-In/Out Location, and Open-Job-Number Clock-In.
-- Preserves the Tech Wall: zero money/rate/cost columns anywhere on crew-readable tables.

-- ============================================================================
-- 1. JOB SCHEDULING TABLES (Office + Supervisor write; Tech reads own visits)
-- ============================================================================
create table public.job_schedules (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  job_id uuid not null references public.jobs on delete cascade,
  title text not null default '',
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  all_day boolean not null default false,
  notes text not null default '',
  created_by uuid null default auth.uid() references public.profiles,
  unique (id, job_id),
  constraint job_schedules_end_after_start check (ends_at > starts_at)
);
create index job_schedules_starts_at_idx on public.job_schedules (starts_at);
create index job_schedules_job_id_idx on public.job_schedules (job_id);

create table public.job_schedule_assignees (
  schedule_id uuid not null,
  job_id uuid not null,
  user_id uuid not null references public.profiles on delete cascade,
  created_at timestamptz not null default now(),
  primary key (schedule_id, user_id),
  foreign key (schedule_id, job_id) references public.job_schedules (id, job_id) on delete cascade
);
create index job_schedule_assignees_user_id_job_id_idx on public.job_schedule_assignees (user_id, job_id);

-- R10: drop default grants (including TRUNCATE) before granting what is needed
revoke all on public.job_schedules, public.job_schedule_assignees from anon, authenticated;
grant select, insert, update, delete on public.job_schedules, public.job_schedule_assignees to authenticated;

alter table public.job_schedules enable row level security;
create policy job_schedules_select on public.job_schedules for select to authenticated
  using (
    private.is_office()
    or (private.is_supervisor() and private.can_see_job(job_id))
    or exists (
      select 1 from public.job_schedule_assignees a
      where a.schedule_id = job_schedules.id and a.user_id = auth.uid()
    )
  );
create policy job_schedules_insert on public.job_schedules for insert to authenticated
  with check (private.is_office() or (private.is_supervisor() and private.can_see_job(job_id)));
create policy job_schedules_update on public.job_schedules for update to authenticated
  using (private.is_office() or (private.is_supervisor() and private.can_see_job(job_id)))
  with check (private.is_office() or (private.is_supervisor() and private.can_see_job(job_id)));
create policy job_schedules_delete on public.job_schedules for delete to authenticated
  using (private.is_office() or (private.is_supervisor() and private.can_see_job(job_id)));

alter table public.job_schedule_assignees enable row level security;
create policy job_schedule_assignees_select on public.job_schedule_assignees for select to authenticated
  using (private.is_office() or user_id = auth.uid() or (private.is_supervisor() and private.can_see_job(job_id)));
create policy job_schedule_assignees_insert on public.job_schedule_assignees for insert to authenticated
  with check (private.is_office() or (private.is_supervisor() and private.can_see_job(job_id)));
create policy job_schedule_assignees_delete on public.job_schedule_assignees for delete to authenticated
  using (private.is_office() or (private.is_supervisor() and private.can_see_job(job_id)));

-- ============================================================================
-- 2. WIDEN private.is_on_job() FOR SCHEDULED CREW & ACTIVE CLOCK-INS
-- ============================================================================
create or replace function private.is_on_job(p_job_id uuid) returns boolean
language sql stable security invoker set search_path = '' as $$
  select exists (select 1 from public.task_assignees where job_id = p_job_id and user_id = auth.uid())
      or exists (select 1 from public.job_schedule_assignees where job_id = p_job_id and user_id = auth.uid())
      or exists (select 1 from public.time_entries where job_id = p_job_id and user_id = auth.uid() and ended_at is null)
$$;

-- ============================================================================
-- 3. GPS LOCATION TRACKING ON public.time_entries
-- ============================================================================
alter table public.time_entries
  add column checkin_lat double precision null check (checkin_lat between -90 and 90),
  add column checkin_lng double precision null check (checkin_lng between -180 and 180),
  add column checkin_accuracy_m double precision null check (checkin_accuracy_m >= 0),
  add column checkin_location_status text not null default 'unavailable'
    check (checkin_location_status in ('ok', 'denied', 'unavailable', 'timeout')),
  add column checkout_lat double precision null check (checkout_lat between -90 and 90),
  add column checkout_lng double precision null check (checkout_lng between -180 and 180),
  add column checkout_accuracy_m double precision null check (checkout_accuracy_m >= 0);

create or replace function private.guard_time_entry() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if auth.uid() is null then return new; end if;
  if tg_op = 'UPDATE' and new.id <> old.id then
    raise exception 'a time entry keeps its id' using errcode = '42501';
  end if;
  if private.is_office() then
    if new.started_at > clock_timestamp() or new.ended_at > clock_timestamp() then
      raise exception 'a time entry cannot be in the future' using errcode = '23514';
    end if;
    if tg_op = 'INSERT' then
      new.user_name := coalesce((select full_name from public.profiles where id = new.user_id), '');
      new.corrected_at := clock_timestamp();
    else
      if new.user_id <> old.user_id then
        raise exception 'a time entry cannot be moved to another person' using errcode = '42501';
      end if;
      if (new.started_at, new.ended_at, new.job_id) is distinct from (old.started_at, old.ended_at, old.job_id) then
        if btrim(new.correction_note) = '' then
          raise exception 'say why the time was changed' using errcode = '23514';
        end if;
        new.corrected_at := clock_timestamp();
      end if;
    end if;
    return new;
  end if;
  -- Tech insert: force who and when; preserve check-in GPS fields; clear checkout/office fields
  if tg_op = 'INSERT' then
    new.user_id := auth.uid();
    new.user_name := coalesce((select full_name from public.profiles where id = auth.uid()), '');
    new.started_at := clock_timestamp();
    new.ended_at := null;
    new.end_was_entered := false;
    new.corrected_at := null;
    new.correction_note := '';
    new.checkout_lat := null;
    new.checkout_lng := null;
    new.checkout_accuracy_m := null;
    if new.checkin_lat is not null and new.checkin_lng is not null then
      new.checkin_location_status := 'ok';
    elsif new.checkin_location_status = 'ok' then
      new.checkin_location_status := 'unavailable';
    end if;
    return new;
  end if;
  -- Tech update: only closing/task/note/checkout GPS may change; checkin GPS is frozen forever
  if to_jsonb(new) - array['ended_at', 'task_id', 'note', 'end_was_entered', 'checkout_lat', 'checkout_lng', 'checkout_accuracy_m']
     is distinct from to_jsonb(old) - array['ended_at', 'task_id', 'note', 'end_was_entered', 'checkout_lat', 'checkout_lng', 'checkout_accuracy_m'] then
    raise exception 'only the time you left, the task and the note can be changed' using errcode = '42501';
  end if;
  if new.task_id is distinct from old.task_id and new.task_id is not null and not private.is_assigned(new.task_id) then
    raise exception 'that task is not yours' using errcode = '42501';
  end if;
  if new.ended_at is distinct from old.ended_at then
    if new.ended_at > clock_timestamp() then
      raise exception 'the time you left cannot be in the future' using errcode = '23514';
    end if;
    new.end_was_entered := coalesce(new.ended_at < clock_timestamp() - interval '5 minutes', false);
  else
    new.end_was_entered := old.end_was_entered;
  end if;
  return new;
end $$;

-- Drop 2-arg check_out and replace with optional GPS params (backwards-compatible via defaults)
drop function if exists public.check_out(uuid, timestamptz);
create function public.check_out(
  p_entry_id uuid,
  p_left_at timestamptz default null,
  p_lat double precision default null,
  p_lng double precision default null,
  p_accuracy_m double precision default null
) returns public.time_entries
language sql security invoker set search_path = '' as $$
  update public.time_entries
  set ended_at = coalesce(p_left_at, clock_timestamp()),
      checkout_lat = coalesce(p_lat, checkout_lat),
      checkout_lng = coalesce(p_lng, checkout_lng),
      checkout_accuracy_m = coalesce(p_accuracy_m, checkout_accuracy_m)
  where id = p_entry_id and ended_at is null
  returning *
$$;
revoke execute on function public.check_out(uuid, timestamptz, double precision, double precision, double precision) from public, anon;
grant execute on function public.check_out(uuid, timestamptz, double precision, double precision, double precision) to authenticated;

-- ============================================================================
-- 4. OPEN-JOB-NUMBER CLOCK-IN RPC (SECURITY DEFINER, ZERO MONEY EXPOSURE)
-- ============================================================================
create function public.clock_in_by_job_number(
  p_entry_id uuid,
  p_job_input text,
  p_lat double precision default null,
  p_lng double precision default null,
  p_accuracy_m double precision default null,
  p_location_status text default 'unavailable'
) returns public.time_entries
language plpgsql security definer set search_path = '' as $$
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

  if not found then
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
end $$;
revoke execute on function public.clock_in_by_job_number(uuid, text, double precision, double precision, double precision, text) from public, anon;
grant execute on function public.clock_in_by_job_number(uuid, text, double precision, double precision, double precision, text) to authenticated;
