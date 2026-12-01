-- Task progress counters ("6 of 15 cables") for crew and office.
-- Techs may update progress_done and may set progress_total/progress_unit once while progress_total is null.

alter table public.tasks
  add column progress_done numeric not null default 0 check (progress_done >= 0),
  add column progress_total numeric null check (progress_total > 0),
  add column progress_unit text not null default '',
  add constraint tasks_progress_done_le_total check (progress_done <= coalesce(progress_total, progress_done));

-- Based on 20261115140000_field_hardening.sql; extends only the tech branch for task progress.
create or replace function private.guard_task_update() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if not private.is_office() and private.leads_job(old.job_id) then
    if (new.id, new.created_at, new.job_id, new.section_id, new.created_by)
       is distinct from (old.id, old.created_at, old.job_id, old.section_id, old.created_by) then
      raise exception 'a task''s job, section and maker are not changed' using errcode = '42501';
    end if;
    return new;
  end if;
  if not private.is_office() then
    if to_jsonb(new) - 'status' - 'progress_done' - 'progress_total' - 'progress_unit'
       is distinct from to_jsonb(old) - 'status' - 'progress_done' - 'progress_total' - 'progress_unit' then
      raise exception 'techs can only change a task''s status' using errcode = '42501';
    end if;
    if old.progress_total is not null
       and (new.progress_total, new.progress_unit) is distinct from (old.progress_total, old.progress_unit) then
      raise exception 'the office sets the total' using errcode = '42501';
    end if;
    if old.progress_unit <> '' and new.progress_unit is distinct from old.progress_unit then
      raise exception 'the office sets the unit' using errcode = '42501';
    end if;
    if old.status = 'done' then
      raise exception 'this task is done' using errcode = '42501';
    end if;
    -- a progress-only update keeps the status, so a To do or Scheduled task can be counted too
    if new.status is distinct from old.status and new.status not in ('in_progress', 'blocked', 'review') then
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
