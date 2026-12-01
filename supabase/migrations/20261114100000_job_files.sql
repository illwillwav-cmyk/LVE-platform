-- Job files: prints the crew can open, and office-only files. A tech table: no money column, ever.
create type public.job_file_kind as enum ('print', 'office', 'photo');

create table public.job_files (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  job_id uuid not null references public.jobs on delete cascade,
  kind public.job_file_kind not null,
  file_name text not null check (btrim(file_name) <> ''),
  storage_path text not null unique,
  mime_type text not null default '',
  size_bytes bigint not null default 0,
  uploaded_by uuid not null default auth.uid() references public.profiles,
  daily_report_id uuid null,   -- its foreign key arrives with daily_reports
  -- named so the field-log and material-request migrations can replace it
  constraint job_files_photo_parent check ((kind = 'photo') = (daily_report_id is not null))
);
create index job_files_job_id_idx on public.job_files (job_id);

alter table public.job_files enable row level security;
create policy job_files_select on public.job_files for select to authenticated
  using (private.is_office() or (kind = 'print' and private.can_see_job(job_id)));
create policy job_files_insert on public.job_files for insert to authenticated with check (private.is_office());
create policy job_files_delete on public.job_files for delete to authenticated using (private.is_office());

-- R10: drop default grants (incl. TRUNCATE) before granting what is needed
revoke all on public.job_files from anon, authenticated;
-- no update, for anyone: an office file can never be turned into a crew file
grant select, insert, delete on public.job_files to authenticated;

insert into storage.buckets (id, name, public, file_size_limit) values ('job-files', 'job-files', false, 52428800);
create policy job_files_office on storage.objects for all to authenticated
  using (bucket_id = 'job-files' and private.is_office()) with check (bucket_id = 'job-files' and private.is_office());
-- a tech can open an object only when they can see its job_files row; that table's own RLS does the deciding.
-- objects.name, never bare name: a bare name would bind to a column of job_files if one were ever added.
create policy job_files_read on storage.objects for select to authenticated
  using (bucket_id = 'job-files' and exists (select 1 from public.job_files f where f.storage_path = objects.name));
