-- Fixes from the review of the Nov 25-27 migrations.
-- 1. A tech may put a task on an open time entry only while they can still see the job (a cancelled job's tasks
--    are gone from the crew), as 20261115000100_cancelled_job_tasks had it; the GPS rewrite dropped can_see_job.
-- 2. Supabase's default privileges grant execute on new public functions to anon; revoking from public does not
--    remove that grant. None of these functions is for signed-out visitors.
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

revoke execute on function public.generate_job_pos_from_bom(uuid) from anon;
revoke execute on function public.confirm_material_fulfillment(uuid, text) from anon;
revoke execute on function public.convert_job_walk_to_estimate(uuid) from anon;
revoke execute on function public.list_crew_catalog_items() from anon;
revoke execute on function public.record_inventory_transaction(text, uuid, numeric, uuid, uuid, uuid, text, numeric, text) from anon;
