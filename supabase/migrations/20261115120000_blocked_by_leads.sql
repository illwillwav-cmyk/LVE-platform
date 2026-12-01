-- Stage 4 review: only the office and supervisors take a task out of Blocked (a tech waits for the roadblock to be
-- resolved), and resolving the last open roadblock puts back the newest roadblock's earlier status, not the oldest's:
-- a lead may move a Blocked task on by hand and it may be blocked again while an older roadblock is still open.

-- 20261115041000_photo_proof.sql's text, plus the tech's Blocked rule.
create or replace function private.guard_task_update() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if private.is_supervisor() and not private.is_office() then
    if (new.id, new.created_at, new.job_id, new.section_id, new.created_by)
       is distinct from (old.id, old.created_at, old.job_id, old.section_id, old.created_by) then
      raise exception 'a task''s job, section and maker are not changed' using errcode = '42501';
    end if;
    return new;
  end if;
  if not private.is_office() then
    if to_jsonb(new) - 'status' is distinct from to_jsonb(old) - 'status' then
      raise exception 'techs can only change a task''s status' using errcode = '42501';
    end if;
    if old.status = 'done' then
      raise exception 'this task is done' using errcode = '42501';
    end if;
    if new.status not in ('in_progress', 'blocked', 'review') then
      raise exception 'techs can only set In progress, Blocked or Ready for review' using errcode = '42501';
    end if;
    -- a tech cannot see every roadblock on the task (another tech's material one), so this does not ask whether one is open
    if old.status = 'blocked' and new.status <> 'blocked' then
      raise exception 'the office or a supervisor takes a task out of Blocked' using errcode = '42501';
    end if;
    if new.requires_photo and new.status = 'review' and old.status <> 'review'
       and not exists (select 1 from public.job_files f
                       where f.task_id = new.id and f.kind = 'photo'
                         and exists (select 1 from storage.objects o
                                     where o.bucket_id = 'job-files' and o.name = f.storage_path)) then
      raise exception 'add a photo to this task first' using errcode = '23514';
    end if;
  end if;
  return new;
end $$;

-- Two roadblocks raised in one transaction must still sort: now() is the transaction's time.
create or replace function private.stamp_roadblock() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare
  v_task_status public.task_status;
begin
  new.created_at := clock_timestamp();
  new.status := 'open';
  new.resolution_note := '';
  new.resolved_at := null;
  new.resolved_by_name := '';
  if new.task_id is null then
    new.task_status_before := null;
  else
    v_task_status := (select status from public.tasks where id = new.task_id);
    if v_task_status = 'blocked' then
      -- already Blocked by an open roadblock: remember what it was before that one
      new.task_status_before := coalesce((select task_status_before from public.roadblocks
                                          where task_id = new.task_id and status = 'open'
                                          order by created_at desc limit 1), 'in_progress');
    else
      new.task_status_before := v_task_status;
    end if;
  end if;
  return new;
end $$;

-- The newest roadblock on the task knows what the task was when it was last blocked.
create or replace function private.after_roadblock_resolved() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if new.status = 'resolved' and new.task_id is not null
     and not exists (select 1 from public.roadblocks where task_id = new.task_id and status = 'open') then
    update public.tasks set status = coalesce((select task_status_before from public.roadblocks where task_id = new.task_id
                                               order by created_at desc limit 1), 'in_progress')
      where id = new.task_id and status = 'blocked';
  end if;
  return null;
end $$;
