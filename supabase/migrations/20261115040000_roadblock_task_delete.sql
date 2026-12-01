-- Deleting a task sets its roadblocks' task_id to null (on delete set null). Postgres does that as an UPDATE, which the
-- guard refused, so a task that ever had a roadblock could not be deleted. Let that one update through: task_id going
-- to null because the task is gone, nothing else changed. A lead cannot use it to detach a roadblock from a live task.
create or replace function private.guard_roadblock_update() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if old.task_id is not null and new.task_id is null
     and to_jsonb(new) - 'task_id' = to_jsonb(old) - 'task_id'
     and not exists (select 1 from public.tasks where id = old.task_id) then
    return new;
  end if;
  if old.status = 'resolved' then
    raise exception 'a resolved roadblock is not changed' using errcode = '42501';
  end if;
  if to_jsonb(new) - array['status', 'resolution_note', 'resolved_at', 'resolved_by_name']
     is distinct from to_jsonb(old) - array['status', 'resolution_note', 'resolved_at', 'resolved_by_name'] then
    raise exception 'a roadblock is not edited; it is resolved' using errcode = '42501';
  end if;
  if new.status = 'resolved' then
    new.resolved_at := clock_timestamp();
    new.resolved_by_name := coalesce((select full_name from public.profiles where id = auth.uid()), '');
  else
    new.resolved_at := null;
    new.resolved_by_name := '';
  end if;
  return new;
end $$;
