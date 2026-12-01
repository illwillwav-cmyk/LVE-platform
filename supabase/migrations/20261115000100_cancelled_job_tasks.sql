-- A cancelled job is closed to the crew for its tasks too, and for the task on a time entry.
-- can_see_job reads jobs under jobs_select, which already says "on the job and not cancelled".
alter policy tasks_select on public.tasks
  using (private.is_office() or (private.is_assigned(id) and private.can_see_job(job_id)));
alter policy tasks_update on public.tasks
  using (private.is_office() or (private.is_assigned(id) and private.can_see_job(job_id)))
  with check (private.is_office() or (private.is_assigned(id) and private.can_see_job(job_id)));

-- guard_time_entry as in 20261114120000_time_entries.sql, but a tech's task must also be on a job they can see
create or replace function private.guard_time_entry() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if auth.uid() is null then return new; end if;   -- no signed-in user: a migration, Studio or the service role (anon holds no grant)
  -- time_entry_changes finds an entry by its id and has no foreign key, so the id is fixed for everyone
  if tg_op = 'UPDATE' and new.id <> old.id then
    raise exception 'a time entry keeps its id' using errcode = '42501';
  end if;
  if private.is_office() then
    -- no hours that have not happened, whoever types them (an open entry's null end passes)
    if new.started_at > clock_timestamp() or new.ended_at > clock_timestamp() then
      raise exception 'a time entry cannot be in the future' using errcode = '23514';
    end if;
    if tg_op = 'INSERT' then
      new.user_name := coalesce((select full_name from public.profiles where id = new.user_id), '');
      new.corrected_at := clock_timestamp();   -- the tech's screen tags it "Entered by the office"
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
  -- anyone else is a tech: a check-in is "me, now, still open", whatever the request said
  if tg_op = 'INSERT' then
    new.user_id := auth.uid();
    new.user_name := coalesce((select full_name from public.profiles where id = auth.uid()), '');
    new.started_at := clock_timestamp();
    new.ended_at := null;  new.end_was_entered := false;  new.corrected_at := null;  new.correction_note := '';
    return new;
  end if;
  -- the same shape as private.guard_task_update: name what may change, freeze every other column, including
  -- any column a later migration adds. end_was_entered is in the list only because this trigger sets it just below.
  if to_jsonb(new) - array['ended_at', 'task_id', 'note', 'end_was_entered']
     is distinct from to_jsonb(old) - array['ended_at', 'task_id', 'note', 'end_was_entered'] then
    raise exception 'only the time you left, the task and the note can be changed' using errcode = '42501';
  end if;
  if new.task_id is distinct from old.task_id and new.task_id is not null and not (private.is_assigned(new.task_id) and private.can_see_job(new.job_id)) then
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
