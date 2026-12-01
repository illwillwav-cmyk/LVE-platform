-- Photo proof: a task can require a photo, and a tech cannot send it for review until an uploaded photo is on that task.
alter table public.tasks add column requires_photo boolean not null default false;

-- a photo can now hang on a task too; it goes with the task
alter table public.job_files add column task_id uuid null;
alter table public.job_files add foreign key (task_id, job_id) references public.tasks (id, job_id) on delete cascade;
create index job_files_task_id_idx on public.job_files (task_id) where task_id is not null;
alter table public.job_files drop constraint job_files_photo_parent;
alter table public.job_files add constraint job_files_photo_parent
  check ((kind = 'photo') = (num_nonnulls(daily_report_id, job_note_id, material_request_id, roadblock_id, task_id) = 1));

-- 20261115030000_roadblocks.sql's text, plus a task's photo for the people on that task (the leads read it through
-- their own arms). The uploader's own arm leaves task photos out, and the task arm needs the job, so a task photo
-- leaves the crew with a cancelled job like the task itself.
drop policy job_files_select on public.job_files;
create policy job_files_select on public.job_files for select to authenticated using (
  private.is_office()
  or (kind = 'print' and private.can_see_job(job_id))
  or (kind = 'photo' and job_note_id is null and roadblock_id is null and task_id is null and uploaded_by = auth.uid())
  or (kind = 'photo' and job_note_id is not null and private.can_see_job(job_id))
  or (kind = 'photo' and roadblock_id is not null and exists (select 1 from public.roadblocks b where b.id = roadblock_id))
  or (kind = 'photo' and task_id is not null and private.is_assigned(task_id) and private.can_see_job(job_id))
  or (private.is_supervisor() and kind <> 'office' and private.can_see_job(job_id)));
drop policy job_files_tech_photo on public.job_files;
create policy job_files_tech_photo on public.job_files for insert to authenticated with check (
  kind = 'photo' and uploaded_by = auth.uid() and private.can_see_job(job_id)
  and storage_path like job_id::text || '/reports/' || auth.uid()::text || '/'
        || coalesce(daily_report_id, job_note_id, material_request_id, roadblock_id, task_id)::text || '/%'
  and (exists (select 1 from public.daily_reports r
               where r.id = daily_report_id and r.author_id = auth.uid() and r.job_id = job_files.job_id)
    or exists (select 1 from public.job_notes n
               where n.id = job_note_id and n.author_id = auth.uid() and n.job_id = job_files.job_id)
    or exists (select 1 from public.material_requests m
               where m.id = material_request_id and m.author_id = auth.uid() and m.job_id = job_files.job_id)
    or exists (select 1 from public.roadblocks b
               where b.id = roadblock_id and b.author_id = auth.uid() and b.job_id = job_files.job_id)
    or (task_id is not null and exists (select 1 from public.tasks t where t.id = task_id and t.job_id = job_files.job_id)
        and (private.is_assigned(task_id) or private.is_supervisor()))));

-- 20261115020000_supervisor.sql's body plus the photo rule in the tech branch. The object check matters: a tech can
-- insert a job_files row through the API without uploading anything. The tech reads the object through job_files_read
-- (it exists for any job_files row they can see), and uploadPhotos uploads before it inserts the row.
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
