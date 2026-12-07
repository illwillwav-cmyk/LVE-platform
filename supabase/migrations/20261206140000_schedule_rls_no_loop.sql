-- A supervisor reading visits looped through RLS when a visit on a non-active job had people on it:
-- job_schedule_assignees_select -> can_see_job -> jobs_select -> is_on_job -> job_schedule_assignees_select -> ...
-- until "stack depth limit exceeded". The supervisor arm of that policy now asks a definer helper that reads the base
-- tables past RLS, with the same answer as before: jobs_select's rule for a supervisor (20261115020000_supervisor.sql).

-- A supervisor sees a job that is active, or one they are on that is not cancelled. A definer reads jobs past RLS, so
-- private.can_see_job() would be true here for every job (see private.sees_job); this asks by role and the caller's own
-- rows instead. is_on_job reads only the caller's rows (auth.uid()), which inside a definer no longer touch RLS.
create function private.supervisor_sees_job(p_job_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_supervisor() and exists (
    select 1 from public.jobs j where j.id = p_job_id
      and (j.status = 'active' or (j.status <> 'cancelled' and private.is_on_job(j.id))))
$$;
revoke execute on function private.supervisor_sees_job(uuid) from public, anon;
grant execute on function private.supervisor_sees_job(uuid) to authenticated;

-- 20261125000000_scheduling_and_gps_time.sql's policy, with the supervisor arm through the helper.
drop policy job_schedule_assignees_select on public.job_schedule_assignees;
create policy job_schedule_assignees_select on public.job_schedule_assignees for select to authenticated
  using (private.is_office() or user_id = auth.uid() or private.supervisor_sees_job(job_id));
