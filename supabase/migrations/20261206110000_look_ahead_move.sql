-- Schedule Look-ahead drag and drop (spec 2026-12-06-lve-schedule-look-ahead-design.md): one drop, or its Undo, in one
-- transaction. The client works out the plan (new dates, people added and removed, task assignees added and removed);
-- this applies all of it or none. Security invoker: the existing RLS on job_schedules, job_schedule_assignees and
-- task_assignees decides every write; the first check only turns a silent no-op (an update or delete RLS hides) into a refusal.
create function public.apply_look_ahead_move(
  p_visit_id uuid,
  p_starts_at timestamptz,          -- null with p_ends_at: the dates stay
  p_ends_at timestamptz,
  p_add_people uuid[],
  p_remove_people uuid[],
  p_add_tasks jsonb,                -- [{"taskId": uuid, "userId": uuid}]
  p_remove_tasks jsonb
) returns void
language plpgsql security invoker set search_path = '' as $$
declare
  v_job uuid;
begin
  select job_id into v_job from public.job_schedules where id = p_visit_id;
  if not found then raise exception 'visit not found' using errcode = 'P0002'; end if;
  -- the same people the visit policies let write (job_schedules_update, job_schedule_assignees_*)
  if not (private.is_office() or (private.is_supervisor() and private.can_see_job(v_job))) then
    raise exception 'only the office or a supervisor can move a visit' using errcode = '42501';
  end if;

  if p_starts_at is not null then
    update public.job_schedules set starts_at = p_starts_at, ends_at = p_ends_at where id = p_visit_id;
  end if;

  delete from public.job_schedule_assignees where schedule_id = p_visit_id and user_id = any(coalesce(p_remove_people, '{}'));
  insert into public.job_schedule_assignees (schedule_id, job_id, user_id)
    select p_visit_id, v_job, u from unnest(coalesce(p_add_people, '{}')) u
    on conflict do nothing;

  -- task_assignees' (task_id, job_id) key refuses a task from another job
  insert into public.task_assignees (task_id, job_id, user_id)
    select (t ->> 'taskId')::uuid, v_job, (t ->> 'userId')::uuid from jsonb_array_elements(coalesce(p_add_tasks, '[]')) t
    on conflict do nothing;
  delete from public.task_assignees a
    using jsonb_array_elements(coalesce(p_remove_tasks, '[]')) t
    where a.task_id = (t ->> 'taskId')::uuid and a.user_id = (t ->> 'userId')::uuid;
end $$;
revoke execute on function public.apply_look_ahead_move(uuid, timestamptz, timestamptz, uuid[], uuid[], jsonb, jsonb) from public, anon;
grant execute on function public.apply_look_ahead_move(uuid, timestamptz, timestamptz, uuid[], uuid[], jsonb, jsonb) to authenticated;
