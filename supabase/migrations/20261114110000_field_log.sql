-- Field log: notes the crew shares and daily reports a tech files. Tech tables: no money column, ever.
-- daily_reports.hours is the tech's statement; job costing trusts time_entries.

create table public.job_notes (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  job_id uuid not null references public.jobs on delete cascade,
  author_id uuid not null references public.profiles,   -- stamped by trigger
  author_name text not null default '',                 -- stamped by trigger
  body text not null check (btrim(body) <> '')
);
create index job_notes_job_id_idx on public.job_notes (job_id);

create table public.daily_reports (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  job_id uuid not null references public.jobs on delete cascade,
  author_id uuid not null references public.profiles,   -- stamped by trigger
  author_name text not null default '',                 -- stamped by trigger
  report_date date not null,
  hours numeric(5,2) not null check (hours > 0 and hours <= 24),
  work_done text not null check (btrim(work_done) <> '')
);
create index daily_reports_job_id_idx on public.daily_reports (job_id);
create index daily_reports_author_id_idx on public.daily_reports (author_id);

-- The author is who is signed in, never what the client sent. Security invoker: anyone can read their own profile row.
create function private.stamp_author() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  new.author_id := auth.uid();
  new.author_name := coalesce((select full_name from public.profiles where id = auth.uid()), '');
  return new;
end $$;
revoke execute on function private.stamp_author() from public, anon;
create trigger job_notes_stamp_author before insert on public.job_notes
  for each row execute function private.stamp_author();
create trigger daily_reports_stamp_author before insert on public.daily_reports
  for each row execute function private.stamp_author();

alter table public.job_notes enable row level security;
create policy job_notes_select on public.job_notes for select to authenticated
  using (private.is_office() or private.can_see_job(job_id));
create policy job_notes_insert on public.job_notes for insert to authenticated
  with check (private.is_office() or private.can_see_job(job_id));

alter table public.daily_reports enable row level security;
create policy daily_reports_select on public.daily_reports for select to authenticated
  using (private.is_office() or author_id = auth.uid());
-- one day wider at each end than the form's window: current_date is the database's UTC date, not the phone's
create policy daily_reports_insert on public.daily_reports for insert to authenticated
  with check (private.is_office()
    or (private.can_see_job(job_id) and report_date between current_date - 8 and current_date + 1));

-- R10: drop default grants (incl. TRUNCATE) before granting what is needed
revoke all on public.job_notes, public.daily_reports from anon, authenticated;
-- no update, no delete, for anyone: a note or a filed report is corrected with a note
grant select, insert on public.job_notes, public.daily_reports to authenticated;

alter table public.job_files add foreign key (daily_report_id) references public.daily_reports;

-- a photo hangs on a daily report or on a note (the material-request migration adds the request)
alter table public.job_files add column job_note_id uuid null references public.job_notes;
alter table public.job_files drop constraint job_files_photo_parent;
alter table public.job_files add constraint job_files_photo_parent
  check ((kind = 'photo') = (num_nonnulls(daily_report_id, job_note_id) = 1));
-- A photo is read by whoever reads the thing it hangs on. The crew reads a note, so the crew reads its photos, and
-- nobody on the crew does once the job is cancelled, the uploader included (job_notes_select has no "own" arm either).
-- A report's photo stays with its author and the office, cancelled job or not, exactly like daily_reports_select.
drop policy job_files_select on public.job_files;
create policy job_files_select on public.job_files for select to authenticated using (
  private.is_office()
  or (kind = 'print' and private.can_see_job(job_id))
  or (kind = 'photo' and job_note_id is null and uploaded_by = auth.uid())
  or (kind = 'photo' and job_note_id is not null and private.can_see_job(job_id)));
create policy job_files_tech_photo on public.job_files for insert to authenticated with check (
  kind = 'photo' and uploaded_by = auth.uid() and private.can_see_job(job_id)
  and storage_path like job_id::text || '/reports/' || auth.uid()::text || '/' || coalesce(daily_report_id, job_note_id)::text || '/%'
  and (exists (select 1 from public.daily_reports r
               where r.id = daily_report_id and r.author_id = auth.uid() and r.job_id = job_files.job_id)
    or exists (select 1 from public.job_notes n
               where n.id = job_note_id and n.author_id = auth.uid() and n.job_id = job_files.job_id)));
-- Text comparison on the folder, not a uuid cast, so a malformed path is refused instead of raising.
create policy job_files_tech_photo_upload on storage.objects for insert to authenticated with check (
  bucket_id = 'job-files'
  and (storage.foldername(objects.name))[2] = 'reports'
  and (storage.foldername(objects.name))[3] = auth.uid()::text
  -- jobs is read under its own RLS, so this is can_see_job without the uuid cast: not cancelled, and on the job
  and exists (select 1 from public.jobs j where j.id::text = (storage.foldername(objects.name))[1]));
