-- Stage 4: a task is Blocked only while it has an open roadblock, for every role and every screen. Here, not with the
-- roadblocks table, so it ships with the screens that ask "What's blocking it?" instead of saving the status.
-- report_roadblock inserts the roadblock before it updates the task, so it passes. Tasks already Blocked stay Blocked.

create function private.guard_task_blocked() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if new.status = 'blocked' and (tg_op = 'INSERT' or old.status <> 'blocked')
     and not exists (select 1 from public.roadblocks where task_id = new.id and status = 'open') then
    raise exception 'say what is blocking this task: report a roadblock' using errcode = '23514';
  end if;
  return new;
end $$;
revoke execute on function private.guard_task_blocked() from public, anon;
create trigger tasks_blocked_needs_roadblock before insert or update of status on public.tasks
  for each row execute function private.guard_task_blocked();
