-- Pictures in the field guides. (1) A guide file gets a caption: a vendor image's source, an illustration's label,
-- or "Photo by <name>, <date>". (2) A tech adds a photo to a step of a published guide; it waits for the office or a
-- supervisor, and Approve attaches it to that step on the live version (the next version copies it, with its caption).
-- Tech table: NO price, cost or total column, ever, and no dollar figure in any text. No definer function (13_tech_wall).

alter table public.guide_files add column caption text not null default '' check (caption !~ '\$\s*[0-9]');

create table public.guide_step_photos (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  guide_id uuid not null references public.guides on delete cascade,
  step_key uuid not null,                                -- the step, across versions
  file_name text not null check (btrim(file_name) <> ''),
  storage_path text not null unique,                     -- 'guides/<guide_id>/<uid>/<uuid>-<name>', the adder's folder
  mime_type text null,
  size_bytes bigint not null default 0,
  added_by uuid not null default auth.uid() references public.profiles,   -- stamped
  added_by_name text not null default '',                                 -- stamped
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  decided_at timestamptz null,
  decided_by_name text not null default '',
  file_id uuid null references public.guide_files on delete set null    -- the step photo Approve made
);
create index guide_step_photos_pending_idx on public.guide_step_photos (created_at) where status = 'pending';

-- Who and when are the database's; a new photo always starts pending.
create function private.stamp_guide_step_photo() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  new.added_by := auth.uid();
  new.added_by_name := coalesce((select full_name from public.profiles where id = auth.uid()), '');
  new.status := 'pending'; new.decided_at := null; new.decided_by_name := ''; new.file_id := null;
  return new;
end $$;
revoke execute on function private.stamp_guide_step_photo() from public, anon;
create trigger guide_step_photos_stamp before insert on public.guide_step_photos
  for each row execute function private.stamp_guide_step_photo();

-- Decided once, never rewritten: only status (pending -> approved/rejected) and the file it made change.
create function private.guard_guide_step_photo() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if to_jsonb(new) - array['status', 'decided_at', 'decided_by_name', 'file_id']
     is distinct from to_jsonb(old) - array['status', 'decided_at', 'decided_by_name', 'file_id']
     or (new.status is distinct from old.status and old.status <> 'pending')
     or (new.file_id is distinct from old.file_id and new.status <> 'approved') then
    raise exception 'a step photo is decided once, never rewritten' using errcode = '42501';
  end if;
  if new.status is distinct from old.status then
    new.decided_at := clock_timestamp();
    new.decided_by_name := coalesce((select full_name from public.profiles where id = auth.uid()), '');
  else
    new.decided_at := old.decided_at; new.decided_by_name := old.decided_by_name;
  end if;
  return new;
end $$;
revoke execute on function private.guard_guide_step_photo() from public, anon;
create trigger guide_step_photos_guard before update on public.guide_step_photos
  for each row execute function private.guard_guide_step_photo();

alter table public.guide_step_photos enable row level security;
create policy guide_step_photos_select on public.guide_step_photos for select to authenticated
  using (added_by = auth.uid() or private.is_office() or private.is_supervisor());
-- anyone who reads the guide adds a photo to a step of its live version, from their own upload folder
create policy guide_step_photos_insert on public.guide_step_photos for insert to authenticated with check (
  added_by = auth.uid()
  and storage_path like 'guides/' || guide_id::text || '/' || auth.uid()::text || '/%'
  and exists (select 1 from public.guides g join public.guide_steps s on s.revision_id = g.published_revision_id
              where g.id = guide_id and s.step_key = guide_step_photos.step_key));
create policy guide_step_photos_update on public.guide_step_photos for update to authenticated
  using (private.is_office() or private.is_supervisor()) with check (private.is_office() or private.is_supervisor());
revoke all on public.guide_step_photos from anon, authenticated;   -- R10
grant select, insert, update on public.guide_step_photos to authenticated;

-- The pending photo opens for whoever reads its row (the adder and the leads), so the office can look before deciding.
create policy guide_step_photos_read on storage.objects for select to authenticated
  using (bucket_id = 'guide-files' and exists (select 1 from public.guide_step_photos p where p.storage_path = objects.name));

-- A lead puts an approved photo on a step of the live version.
create policy guide_files_insert_step_photo on public.guide_files for insert to authenticated with check (
  uploaded_by = auth.uid() and kind = 'photo' and step_id is not null
  and (private.is_office() or private.is_supervisor())
  and exists (select 1 from public.guides g where g.id = guide_id and g.published_revision_id = revision_id)
  and exists (select 1 from public.guide_step_photos p where p.guide_id = guide_files.guide_id
              and p.storage_path = guide_files.storage_path and p.status = 'approved'));

-- As before, plus: an approved step photo of this guide (someone else's folder, named by the leads' Approve).
create or replace function private.guard_guide_file_path() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if auth.uid() is not null
     and new.storage_path not like 'guides/' || new.guide_id::text || '/' || auth.uid()::text || '/%'
     and not exists (select 1 from public.guide_files f join public.guide_revisions p on p.id = f.revision_id
                     where f.guide_id = new.guide_id and f.storage_path = new.storage_path
                       and p.status in ('published', 'superseded'))
     and not exists (select 1 from public.guide_step_photos s where s.guide_id = new.guide_id
                     and s.storage_path = new.storage_path and s.status = 'approved') then
    raise exception 'a file row names your own upload or a published file of this guide' using errcode = '42501';
  end if;
  return new;
end $$;

-- Approve: the photo goes under its step on the live version, credited. Runs as the caller: RLS and the guards decide.
create function public.approve_step_photo(p_id uuid) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  p public.guide_step_photos;
  v_rev uuid;
  v_step uuid;
  v_file uuid;
begin
  update public.guide_step_photos set status = 'approved' where id = p_id and status = 'pending' returning * into p;
  if not found then
    raise exception 'this photo is not waiting for approval' using errcode = 'P0002';
  end if;
  select g.published_revision_id, s.id into v_rev, v_step from public.guides g
    join public.guide_steps s on s.revision_id = g.published_revision_id and s.step_key = p.step_key
    where g.id = p.guide_id;
  if v_step is null then
    raise exception 'that step is no longer in the guide' using errcode = 'P0002';
  end if;
  insert into public.guide_files (guide_id, revision_id, step_id, kind, file_name, storage_path, mime_type, size_bytes, caption)
    values (p.guide_id, v_rev, v_step, 'photo', p.file_name, p.storage_path, p.mime_type, p.size_bytes,
            'Photo by ' || p.added_by_name || ', ' || to_char(p.created_at at time zone 'America/Phoenix', 'FMMon FMDD, YYYY'))
    returning id into v_file;
  update public.guide_step_photos set file_id = v_file where id = p_id;
  return v_file;
end $$;
revoke execute on function public.approve_step_photo(uuid) from public, anon;
grant execute on function public.approve_step_photo(uuid) to authenticated;

-- As before, and the caption comes along to the new version.
create or replace function public.start_guide_revision(p_guide_id uuid) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  v_live uuid;
  v_revision uuid;
begin
  select id into v_revision from public.guide_revisions
    where guide_id = p_guide_id and author_id = auth.uid() and status in ('draft', 'submitted', 'sent_back');
  if found then
    return v_revision;
  end if;
  select published_revision_id into v_live from public.guides where id = p_guide_id;
  if v_live is null then
    raise exception 'this guide has no published version' using errcode = 'P0002';
  end if;
  insert into public.guide_revisions (guide_id, base_revision_id, title, summary, tools, done_looks_like, category, tags)
    select guide_id, id, title, summary, tools, done_looks_like, category, tags
    from public.guide_revisions where id = v_live
    returning id into v_revision;
  insert into public.guide_steps (revision_id, step_key, sort_order, body)
    select v_revision, step_key, sort_order, body from public.guide_steps where revision_id = v_live;
  insert into public.guide_files (guide_id, revision_id, step_id, kind, file_name, storage_path, mime_type, size_bytes, caption)
    select f.guide_id, v_revision, ns.id, f.kind, f.file_name, f.storage_path, f.mime_type, f.size_bytes, f.caption
    from public.guide_files f
    left join public.guide_steps os on os.id = f.step_id
    left join public.guide_steps ns on ns.revision_id = v_revision and ns.step_key = os.step_key
    where f.revision_id = v_live
    order by f.created_at, f.id;   -- the guide shows photos in the order they were added
  return v_revision;
end $$;
