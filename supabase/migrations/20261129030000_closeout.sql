-- Slice 6, closeout: a punch list made of tasks, as-built prints, three sign-offs (test and aim, the customer's
-- walkthrough signature, or the office's "Not needed" with a reason), and a warranty recorded when the job completes.
-- The database is the judge: a job becomes Complete only when the checklist is done and the warranty start is set.

-- A punch item is a task. No guard change: the tech branch of guard_task_update (20261128010000_task_progress.sql)
-- freezes every column but status and progress, so a tech cannot flip it.
alter table public.tasks add column punch boolean not null default false;

alter table public.job_files add column as_built boolean not null default false,
  add constraint job_files_as_built_print check (not as_built or kind = 'print');

alter table public.jobs
  add column warranty_start date null,
  add column warranty_months int not null default 12 check (warranty_months between 1 and 120),
  add column completed_at timestamptz null,
  add column completed_by uuid null references public.profiles;

create type public.closeout_check as enum ('as_builts', 'test_aim', 'walkthrough');

-- One row per job per check, never edited: to redo one the office deletes it and it is signed again.
create table public.closeout_signoffs (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  job_id uuid not null references public.jobs on delete cascade,
  kind public.closeout_check not null,
  not_needed boolean not null default false,
  note text not null default '',            -- the reason, when Not needed
  signer_name text not null default '',     -- the customer, on a walkthrough
  signature_path text null unique,
  author_id uuid not null default auth.uid() references public.profiles,
  author_name text not null default '',
  unique (job_id, kind),
  check (not not_needed or btrim(note) <> ''),
  -- the as-builts row exists only to skip it: as-built files tick it otherwise
  check (kind <> 'as_builts' or not_needed),
  check (kind = 'walkthrough' or signature_path is null),
  check (kind <> 'walkthrough' or not_needed or (btrim(signer_name) <> '' and signature_path is not null))
);
create index closeout_signoffs_job_id_idx on public.closeout_signoffs (job_id);
create trigger closeout_signoffs_stamp before insert on public.closeout_signoffs
  for each row execute function private.stamp_author();
-- the signed day is the server's, so nobody backdates a sign-off (it also sets the default warranty start)
create function private.closeout_signoff_now() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  new.created_at := now();
  return new;
end $$;
revoke execute on function private.closeout_signoff_now() from public, anon;
create trigger closeout_signoffs_now before insert on public.closeout_signoffs
  for each row execute function private.closeout_signoff_now();

alter table public.closeout_signoffs enable row level security;
-- a cancelled job hides them, through jobs_select
create policy closeout_signoffs_select on public.closeout_signoffs for select to authenticated
  using (private.is_office() or private.can_see_job(job_id));
-- Only the office skips a row. The crew signs only on an active job they are on; a supervisor leads only active jobs.
-- A signature sits in the signer's own photo folder, under this sign-off's id.
-- Everyone, the office too, keeps a signature inside this job's folder, so the read policy below can't expose another job's file.
create policy closeout_signoffs_insert on public.closeout_signoffs for insert to authenticated with check (
  (signature_path is null or signature_path like job_id::text || '/%')
  and (private.is_office()
       or (not not_needed
           and (private.leads_job(job_id)
                or (private.is_on_job(job_id) and exists (select 1 from public.jobs j where j.id = job_id and j.status = 'active')))
           and (signature_path is null
                or signature_path like job_id::text || '/reports/' || auth.uid()::text || '/' || id::text || '/%'))));
create policy closeout_signoffs_delete on public.closeout_signoffs for delete to authenticated
  using (private.is_office());
revoke all on public.closeout_signoffs from anon, authenticated;
-- no update, for anyone
grant select, insert, delete on public.closeout_signoffs to authenticated;

-- The upload is covered by job_files_tech_photo_upload (crew, supervisors) and job_files_office.
-- Anyone who can see the sign-off row can open its signature.
create policy closeout_signatures_read on storage.objects for select to authenticated using (
  bucket_id = 'job-files'
  and exists (select 1 from public.closeout_signoffs s where s.signature_path = objects.name));

-- Mirrors closeoutReady in lib/closeout.ts.
create function private.closeout_ready(p_job_id uuid) returns boolean
language sql stable security invoker set search_path = '' as $$
  select not exists (select 1 from public.tasks t where t.job_id = p_job_id and t.punch and t.status <> 'done')
     and (exists (select 1 from public.job_files f where f.job_id = p_job_id and f.as_built)
          or exists (select 1 from public.closeout_signoffs s where s.job_id = p_job_id and s.kind = 'as_builts'))
     and exists (select 1 from public.closeout_signoffs s where s.job_id = p_job_id and s.kind = 'test_aim')
     and exists (select 1 from public.closeout_signoffs s where s.job_id = p_job_id and s.kind = 'walkthrough')
$$;
revoke execute on function private.closeout_ready(uuid) from public, anon;
grant execute on function private.closeout_ready(uuid) to authenticated;

-- Same as 20261128050000_job_without_estimate.sql, then the closeout steps: Complete needs the warranty start and
-- a done checklist, and stamps who and when; any other status clears them (reopening keeps the warranty dates).
create or replace function private.guard_job_update() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if new.job_number <> old.job_number or new.estimate_id is distinct from old.estimate_id
     or new.baseline_version_id is distinct from old.baseline_version_id
     or new.project_estimate_id is distinct from old.project_estimate_id or new.phase_no is distinct from old.phase_no
     or new.jobber_job_id is distinct from old.jobber_job_id then
    raise exception 'job number and baseline cannot change';
  end if;
  -- otherwise cancel, revise, reopen would leave the old baseline under the new version
  if old.status = 'cancelled' and new.status <> 'cancelled' then
    raise exception 'a cancelled job cannot be reopened';
  end if;
  if new.status = 'complete' and old.status <> 'complete' then
    if new.warranty_start is null then
      raise exception 'set the warranty start first';
    end if;
    if not private.closeout_ready(new.id) then
      raise exception 'finish the closeout checklist first';
    end if;
    new.completed_at := now();
    new.completed_by := auth.uid();
  elsif new.status <> 'complete' then
    new.completed_at := null;
    new.completed_by := null;
  else
    -- jobs completed before closeout existed have no warranty start; once one is set it stays
    if old.warranty_start is not null and new.warranty_start is null then
      raise exception 'a complete job keeps its warranty start';
    end if;
    new.completed_at := old.completed_at;
    new.completed_by := old.completed_by;
  end if;
  return new;
end $$;

-- A job is born active: Complete only comes through the update guard above, with its checklist.
create function private.guard_job_insert_closeout() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if new.status = 'complete' then
    raise exception 'finish the closeout checklist first';
  end if;
  new.completed_at := null;
  new.completed_by := null;
  return new;
end $$;
revoke execute on function private.guard_job_insert_closeout() from public, anon;
create trigger jobs_insert_closeout before insert on public.jobs
  for each row execute function private.guard_job_insert_closeout();
