-- Site notes and files: what stays true at an address across every job there. Tech tables: no money column, ever.
create type public.site_file_kind as enum ('crew', 'office');

create table public.site_notes (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  property_id uuid not null references public.properties,
  author_id uuid not null default auth.uid() references public.profiles,   -- the default only spares the client sending it; site_notes_stamp sets it
  author_name text not null default '',
  body text not null check (btrim(body) <> '')
);
create index site_notes_property_id_idx on public.site_notes (property_id);
create trigger site_notes_stamp before insert on public.site_notes
  for each row execute function private.stamp_author();

create table public.site_files (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  property_id uuid not null references public.properties,
  kind public.site_file_kind not null,
  file_name text not null check (btrim(file_name) <> ''),
  storage_path text not null unique,
  mime_type text null,
  size_bytes bigint not null default 0,
  uploaded_by uuid not null default auth.uid() references public.profiles
);
create index site_files_property_id_idx on public.site_files (property_id);

-- A tech sees a site through a job they can see there. It asks can_see_job, so "on the job" and "cancelled is closed"
-- stay decided in jobs_select alone.
create function private.can_see_site(p_property_id uuid) returns boolean
language sql stable security invoker set search_path = '' as $$
  select exists (select 1 from public.jobs j where j.property_id = p_property_id and private.can_see_job(j.id))
$$;
revoke execute on function private.can_see_site(uuid) from public, anon;
grant execute on function private.can_see_site(uuid) to authenticated;

alter table public.site_notes enable row level security;
create policy site_notes_select on public.site_notes for select to authenticated
  using (private.is_office() or private.can_see_site(property_id));
-- a tech with a visible job at the site may add a note; site_notes_stamp has already set the author to auth.uid()
create policy site_notes_insert on public.site_notes for insert to authenticated
  with check (private.is_office() or private.can_see_site(property_id));
create policy site_notes_update on public.site_notes for update to authenticated
  using (private.is_office()) with check (private.is_office());
create policy site_notes_delete on public.site_notes for delete to authenticated using (private.is_office());

alter table public.site_files enable row level security;
create policy site_files_select on public.site_files for select to authenticated
  using (private.is_office() or (kind = 'crew' and private.can_see_site(property_id)));
-- a tech adds only a crew photo, in their own folder, at a site where they have a visible job
create policy site_files_insert on public.site_files for insert to authenticated with check (
  private.is_office()
  or (kind = 'crew' and uploaded_by = auth.uid() and private.can_see_site(property_id)
      and storage_path like 'sites/' || property_id::text || '/crew/' || auth.uid()::text || '/%'));
create policy site_files_delete on public.site_files for delete to authenticated using (private.is_office());

-- R10: drop default grants (incl. TRUNCATE) before granting what is needed
revoke all on public.site_notes, public.site_files from anon, authenticated;
grant select, insert, update, delete on public.site_notes to authenticated;
-- no update on site_files, for anyone: an office file can never become a crew file
grant select, insert, delete on public.site_files to authenticated;

-- Storage, bucket job-files: the office already has every object (job_files_office); a tech opens a site file only
-- when they can read its row.
create policy site_files_read on storage.objects for select to authenticated
  using (bucket_id = 'job-files' and exists (select 1 from public.site_files f where f.storage_path = objects.name));
-- the object itself: only into their own folder of a site where they have a visible job (jobs is read under its own RLS).
-- Text comparison on the folder, not a uuid cast, so a malformed path is refused instead of raising.
create policy site_files_tech_upload on storage.objects for insert to authenticated with check (
  bucket_id = 'job-files'
  and (storage.foldername(objects.name))[1] = 'sites'
  and (storage.foldername(objects.name))[3] = 'crew'
  and (storage.foldername(objects.name))[4] = auth.uid()::text
  and exists (select 1 from public.jobs j where j.property_id::text = (storage.foldername(objects.name))[2]));
