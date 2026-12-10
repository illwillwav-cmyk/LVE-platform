-- Prints (plan sheets) marked up on a job walk (design 2026-12-09-lve-walk-prints-design). A walk's sheets are tiled into
-- the drawings bucket under walks/<walk>/<print>/… (the takeoff tile layout); pins, cable runs and markup are one row each
-- in page space, so two people never overwrite each other. Converting the walk makes each print a takeoff sheet of the
-- estimate (same id, tiles not copied) with the walk's markup as a read-only reference layer. No money here: techs read
-- every column.

-- ============================================================================
-- 1. Who may edit a walk. THE one rule: office, supervisors, and anyone on the walk's list (job_walk_assignees).
-- ============================================================================
create function private.can_edit_walk(p_walk uuid) returns boolean
language sql stable security invoker set search_path = '' as $$
  select private.is_office() or private.is_supervisor()
    or private.is_walk_assignee(p_walk)
$$;
-- Not yet an estimate: after the convert the markup is the estimate's reference record, read only for everyone, even if
-- someone sets the walk's status back by hand (converted_estimate_id stays).
create function private.walk_open(p_walk uuid) returns boolean
language sql stable security invoker set search_path = '' as $$
  select exists (select 1 from public.job_walks w where w.id = p_walk and w.status <> 'converted' and w.converted_estimate_id is null)
$$;
-- Whether a takeoff sheet uses these tiles, asked past RLS: a supervisor or tech can't read takeoff_sheets, and to them
-- the sheet would look absent. Answers a yes/no about one id only.
create function private.takeoff_sheet_exists(p_id text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.takeoff_sheets s where s.id::text = p_id)
$$;
revoke execute on function private.takeoff_sheet_exists(text) from public, anon;
grant execute on function private.takeoff_sheet_exists(text) to authenticated;
revoke execute on function private.can_edit_walk(uuid), private.walk_open(uuid) from public, anon;
grant execute on function private.can_edit_walk(uuid), private.walk_open(uuid) to authenticated;

-- ============================================================================
-- 2. A camera's horizontal field of view on its catalogue item (set by the office in the item form). A camera pin linked
--    to the item starts its cone there; the pin's own angle overrides it. The pin picker reads it through
--    walk_camera_items (names, styles and angles only: the tech pages read no items).
-- ============================================================================
alter table public.items add column hfov_deg numeric(5,2) null check (hfov_deg between 1 and 360);

create function public.walk_camera_items() returns table (id uuid, name text, device_style public.device_style, hfov_deg numeric)
language sql stable security definer set search_path = '' as $$
  select i.id, i.name, i.device_style, i.hfov_deg from public.items i
  where i.device_type = 'camera' and i.is_active and auth.uid() is not null
  order by i.name, i.id
$$;
revoke execute on function public.walk_camera_items() from public, anon;
grant execute on function public.walk_camera_items() to authenticated;

-- ============================================================================
-- 3. Tables
-- ============================================================================
create table public.job_walk_prints (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  created_by uuid null default auth.uid() references public.profiles on delete set null,
  walk_id uuid not null references public.job_walks on delete cascade,
  file_name text not null default '',
  size_bytes bigint not null check (size_bytes > 0),     -- of the source file (a PDF or a photo); the file is not stored
  page_count int not null check (page_count > 0),
  page_no int not null check (page_no between 1 and page_count),
  name text not null default '' check (length(name) <= 200),
  page_box numeric(12,4)[] not null check (cardinality(page_box) = 4),   -- as takeoff_sheets
  page_rotate smallint not null check (page_rotate in (0, 90, 180, 270)),
  user_unit numeric(10,4) not null default 1 check (user_unit > 0),
  images jsonb not null check (jsonb_typeof(images) = 'object'),
  ft_per_pt numeric(14,8) null check (ft_per_pt > 0),    -- the sheet's scale; null = none yet
  sort_order float8 not null default 0,
  unique (id, walk_id)
);
create index job_walk_prints_walk_id_idx on public.job_walk_prints (walk_id);
-- One print per page of a file on a walk: two people adding the same PDF at once can't split the markup over two copies
-- (the convert makes one takeoff sheet per page).
create unique index job_walk_prints_page_key on public.job_walk_prints (walk_id, file_name, size_bytes, page_no);

create table public.job_walk_print_marks (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid null default auth.uid() references public.profiles on delete set null,
  walk_id uuid not null,
  print_id uuid not null,
  kind text not null check (kind in ('device', 'note', 'question', 'photo', 'cable', 'pen', 'arrow', 'cloud', 'text')),
  points jsonb not null check (jsonb_typeof(points) = 'array' and jsonb_array_length(points) between 1 and 2000),  -- [[x, y], …] page space
  color text not null default '#ef4444' check (color in ('#ef4444', '#facc15', '#22c55e', '#3b82f6', '#111827')),  -- lib/walk-markup MARK_COLORS
  device_type public.device_type null,
  device_style public.device_style null,
  item_id uuid null references public.items on delete set null,   -- the catalogue camera (its hfov_deg starts the cone)
  label text not null default '' check (length(label) <= 200),   -- where it is
  note text not null default '' check (length(note) <= 2000),    -- the note, the question, or a text mark's words
  fov_dir numeric(6,2) null check (fov_dir >= 0 and fov_dir < 360),       -- degrees, counter-clockwise from page +x
  fov_angle numeric(5,2) null check (fov_angle > 0 and fov_angle <= 360),
  fov_range numeric(14,4) null check (fov_range > 0),                     -- page units
  lens_mm numeric(6,2) null check (lens_mm > 0),
  mount_height_ft numeric(6,2) null check (mount_height_ft > 0),
  foreign key (print_id, walk_id) references public.job_walk_prints (id, walk_id) on delete cascade,
  unique (id, walk_id),
  constraint job_walk_print_marks_points_xy check (
    not jsonb_path_exists(points, 'strict $[*] ? (@.type() != "array")')
    and not jsonb_path_exists(points, 'strict $[*] ? (@.size() != 2)')
    and not jsonb_path_exists(points, 'strict $[*] ? (@[*].type() != "number")')),
  constraint job_walk_print_marks_shape check (case
    when kind in ('device', 'note', 'question', 'photo', 'text') then jsonb_array_length(points) = 1
    when kind in ('arrow', 'cloud') then jsonb_array_length(points) = 2
    else jsonb_array_length(points) >= 2 end),
  constraint job_walk_print_marks_device check ((kind = 'device') = (device_type is not null)),
  constraint job_walk_print_marks_text check (kind <> 'text' or btrim(note) <> ''),
  constraint job_walk_print_marks_fov check (kind = 'device' or num_nulls(item_id, fov_dir, fov_angle, fov_range, lens_mm, mount_height_ft) = 6)
);
create index job_walk_print_marks_print_id_idx on public.job_walk_print_marks (print_id);
create index job_walk_print_marks_walk_id_idx on public.job_walk_print_marks (walk_id);
create index job_walk_print_marks_item_id_idx on public.job_walk_print_marks (item_id) where item_id is not null;

create trigger job_walk_print_marks_touch before update on public.job_walk_print_marks
  for each row execute function private.touch_job_walk_updated_at();

-- A walk photo can belong to a pin of its own walk. Deleting the pin keeps the photo as a plain walk photo.
alter table public.job_walk_photos add column print_mark_id uuid null;
alter table public.job_walk_photos add constraint job_walk_photos_print_mark_fkey
  foreign key (print_mark_id, walk_id) references public.job_walk_print_marks (id, walk_id) on delete set null (print_mark_id);
create index job_walk_photos_print_mark_id_idx on public.job_walk_photos (print_mark_id) where print_mark_id is not null;

alter table public.job_walk_prints enable row level security;
alter table public.job_walk_print_marks enable row level security;

-- Read: whoever may edit the walk. Write: the same, while the walk is not yet an estimate. A print row goes in only once
-- its overview tile is stored (as add_sheet), so no sheet ever shows with nothing to draw.
create policy job_walk_prints_select on public.job_walk_prints for select to authenticated using (private.can_edit_walk(walk_id));
create policy job_walk_prints_insert on public.job_walk_prints for insert to authenticated
  with check (private.can_edit_walk(walk_id) and private.walk_open(walk_id)
              and exists (select 1 from storage.objects o where o.bucket_id = 'drawings'
                          and o.name = 'walks/' || job_walk_prints.walk_id::text || '/' || job_walk_prints.id::text || '/0/0_0'));
create policy job_walk_prints_update on public.job_walk_prints for update to authenticated
  using (private.can_edit_walk(walk_id) and private.walk_open(walk_id))
  with check (private.can_edit_walk(walk_id) and private.walk_open(walk_id));
create policy job_walk_prints_delete on public.job_walk_prints for delete to authenticated
  using (private.can_edit_walk(walk_id) and private.walk_open(walk_id));

create policy job_walk_print_marks_select on public.job_walk_print_marks for select to authenticated using (private.can_edit_walk(walk_id));
create policy job_walk_print_marks_insert on public.job_walk_print_marks for insert to authenticated
  with check (private.can_edit_walk(walk_id) and private.walk_open(walk_id));
create policy job_walk_print_marks_update on public.job_walk_print_marks for update to authenticated
  using (private.can_edit_walk(walk_id) and private.walk_open(walk_id))
  with check (private.can_edit_walk(walk_id) and private.walk_open(walk_id));
create policy job_walk_print_marks_delete on public.job_walk_print_marks for delete to authenticated
  using (private.can_edit_walk(walk_id) and private.walk_open(walk_id));

-- R10: drop default grants (incl. TRUNCATE) before granting what is needed. Updates name single columns, so a save of
-- one field never carries another person's stale value for the rest.
revoke all on public.job_walk_prints, public.job_walk_print_marks from anon, authenticated;
grant select, insert, delete on public.job_walk_prints, public.job_walk_print_marks to authenticated;
grant update (name, ft_per_pt, sort_order) on public.job_walk_prints to authenticated;
grant update (points, color, device_type, device_style, item_id, label, note, fov_dir, fov_angle, fov_range, lens_mm, mount_height_ft)
  on public.job_walk_print_marks to authenticated;

-- ============================================================================
-- 4. Tiles: drawings/walks/<walk>/<print>/<level>/<col>_<row> (and …/thumb). Mirrors the walk photo bucket: whoever may
--    edit the walk reads and adds; a print's tiles go only once its row is gone and no takeoff sheet uses them.
--    Text compare on the folders, so a malformed path is refused instead of raising; objects.name
--    always qualified (job_walk_prints and takeoff_sheets have a name column too).
-- ============================================================================
create policy drawings_objects_walk_select on storage.objects for select to authenticated using (
  bucket_id = 'drawings' and (storage.foldername(objects.name))[1] = 'walks'
  and exists (select 1 from public.job_walks w where w.id::text = (storage.foldername(objects.name))[2] and private.can_edit_walk(w.id)));
create policy drawings_objects_walk_insert on storage.objects for insert to authenticated with check (
  bucket_id = 'drawings' and (storage.foldername(objects.name))[1] = 'walks'
  and exists (select 1 from public.job_walks w where w.id::text = (storage.foldername(objects.name))[2]
              and private.can_edit_walk(w.id) and private.walk_open(w.id)));
create policy drawings_objects_walk_delete on storage.objects for delete to authenticated using (
  bucket_id = 'drawings' and (storage.foldername(objects.name))[1] = 'walks'
  and exists (select 1 from public.job_walks w where w.id::text = (storage.foldername(objects.name))[2] and private.can_edit_walk(w.id))
  and not exists (select 1 from public.job_walk_prints p where p.id::text = (storage.foldername(objects.name))[3])
  and not private.takeoff_sheet_exists((storage.foldername(objects.name))[3]));
-- Photos of prints are photographs: their tiles are JPEG (a PNG overview of a photo can pass the bucket's 5 MB).
update storage.buckets set allowed_mime_types = array['image/webp', 'image/png', 'image/jpeg'] where id = 'drawings';
-- A converted walk's sheet on a job's Plans (seed_job_sheets copies the takeoff sheet): the job's crew read its tiles.
create policy drawings_objects_walk_job_select on storage.objects for select to authenticated using (
  bucket_id = 'drawings' and (storage.foldername(objects.name))[1] = 'walks'
  and exists (select 1 from public.job_sheets s where s.takeoff_sheet_id::text = (storage.foldername(objects.name))[3]));
-- 20261201260000_job_plans.sql's text, plus the same guard for a walk print's tiles (the office deletes in drawings freely)
drop policy drawings_objects_delete on storage.objects;
create policy drawings_objects_delete on storage.objects for delete to authenticated
  using (bucket_id = 'drawings' and private.is_office()
         and not exists (select 1 from public.takeoff_sheets s where s.id::text = (storage.foldername(objects.name))[2])
         and not exists (select 1 from public.job_sheets s where s.id::text = (storage.foldername(objects.name))[3])
         and not exists (select 1 from public.job_walk_prints p where p.id::text = (storage.foldername(objects.name))[3])
         and not exists (select 1 from public.takeoff_sheets s where s.id::text = (storage.foldername(objects.name))[3]));

-- ============================================================================
-- 5. Convert: each print becomes a takeoff sheet of the new estimate with the print's own id (so the reference layer is
--    the marks whose print_id is the sheet id), its tiles where they are (images.prefix), and the walk's scale on
--    version 1. Called by convert_job_walk_to_estimate (definer, office checked there).
-- ============================================================================
create function private.walk_prints_to_takeoff(p_walk uuid, p_estimate uuid, p_version uuid) returns void
language plpgsql security invoker set search_path = '' as $$
begin
  insert into public.takeoff_drawings (estimate_id, file_name, size_bytes, page_count)
    select distinct on (file_name, size_bytes) p_estimate, file_name, size_bytes, page_count
    from public.job_walk_prints where walk_id = p_walk
    order by file_name, size_bytes, created_at
    on conflict (estimate_id, file_name, size_bytes) do nothing;
  -- the same page of the same file added twice: the first one stands
  insert into public.takeoff_sheets (id, drawing_id, page_no, name, page_box, page_rotate, user_unit, images)
    select distinct on (d.id, p.page_no) p.id, d.id, p.page_no, coalesce(nullif(p.name, ''), p.file_name), p.page_box, p.page_rotate,
           p.user_unit, p.images || jsonb_build_object('prefix', 'walks/' || p.walk_id::text)
    from public.job_walk_prints p
    join public.takeoff_drawings d on d.estimate_id = p_estimate and d.file_name = p.file_name and d.size_bytes = p.size_bytes
    where p.walk_id = p_walk
    order by d.id, p.page_no, p.sort_order, p.created_at
    on conflict do nothing;
  insert into public.takeoff_sheet_states (version_id, sheet_id, ft_per_pt)
    select p_version, p.id, p.ft_per_pt
    from public.job_walk_prints p join public.takeoff_sheets s on s.id = p.id
    where p.walk_id = p_walk and p.ft_per_pt is not null
    on conflict do nothing;
end $$;
revoke execute on function private.walk_prints_to_takeoff(uuid, uuid, uuid) from public, anon, authenticated;

create function private.tmp_patch(p_fn regprocedure, p_from text, p_to text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if (length(d) - length(replace(d, p_from, ''))) / length(p_from) <> 1 then
    raise exception '% does not contain exactly one %', p_fn, p_from;
  end if;
  execute replace(d, p_from, p_to);
end $$;
select private.tmp_patch('public.convert_job_walk_to_estimate(uuid)',
  'update public.job_walks
  set status = ''converted''',
  'perform private.walk_prints_to_takeoff(p_walk_id, v_est_id, v_ver_id);

  update public.job_walks
  set status = ''converted''');
drop function private.tmp_patch(regprocedure, text, text);

-- Live: everyone on the walk sees the others' prints and marks (Realtime applies each table's select policy).
alter publication supabase_realtime add table public.job_walk_prints, public.job_walk_print_marks;
