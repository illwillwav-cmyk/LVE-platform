-- Takeoff stage 2: the record of each source PDF (never the file) and its imported pages, kept as images in a private bucket.
-- No money here, but office-only all the same in this stage.

create table public.takeoff_drawings (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  estimate_id uuid not null references public.estimates on delete cascade,
  file_name text not null default '',
  size_bytes bigint not null check (size_bytes > 0),   -- of the source file; nothing of that size is stored
  page_count int not null check (page_count > 0),      -- pages in the file, not sheets imported
  unique (estimate_id, file_name, size_bytes)          -- how the same file is recognised when it is picked again
);
create index takeoff_drawings_estimate_id_idx on public.takeoff_drawings (estimate_id);

create table public.takeoff_sheets (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  drawing_id uuid not null references public.takeoff_drawings on delete cascade,
  page_no int not null check (page_no >= 1),
  name text not null default '',
  rotation smallint not null default 0 check (rotation in (0, 90, 180, 270)),          -- viewing turn added to the page's own
  page_box numeric(12,4)[] not null check (cardinality(page_box) = 4),                 -- [x0, y0, x1, y1] in page space
  page_rotate smallint not null check (page_rotate in (0, 90, 180, 270)),              -- the page's own /Rotate
  user_unit numeric(10,4) not null default 1 check (user_unit > 0),
  images jsonb not null,                                                               -- { tile, levels: [{ scale, width, height }] }
  unique (drawing_id, page_no)                                                         -- only imported pages have a row
);

alter table public.takeoff_drawings enable row level security;
alter table public.takeoff_sheets enable row level security;
create policy takeoff_drawings_select on public.takeoff_drawings for select to authenticated using (private.is_office());
create policy takeoff_drawings_insert on public.takeoff_drawings for insert to authenticated with check (private.is_office());
create policy takeoff_drawings_delete on public.takeoff_drawings for delete to authenticated using (private.is_office());   -- the marks migration replaces it
create policy takeoff_sheets_select on public.takeoff_sheets for select to authenticated using (private.is_office());
create policy takeoff_sheets_insert on public.takeoff_sheets for insert to authenticated with check (private.is_office());
create policy takeoff_sheets_update on public.takeoff_sheets for update to authenticated
  using (private.is_office()) with check (private.is_office());

-- R10: drop default grants (incl. TRUNCATE) before granting what is needed
revoke all on public.takeoff_drawings, public.takeoff_sheets from anon, authenticated;
grant select, insert, delete on public.takeoff_drawings to authenticated;
-- only rotation changes: the page geometry is what the marks are measured in; a sheet goes only with its drawing
grant select, insert, update (rotation) on public.takeoff_sheets to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('drawings', 'drawings', false, 5242880, array['image/webp', 'image/png']);
-- no update policy: a stored image is never overwritten (an import that finds its image already there treats it as done)
create policy drawings_objects_select on storage.objects for select to authenticated
  using (bucket_id = 'drawings' and private.is_office());
create policy drawings_objects_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'drawings' and private.is_office());
create policy drawings_objects_delete on storage.objects for delete to authenticated
  using (bucket_id = 'drawings' and private.is_office());

-- Records one imported page, after its images are stored. Idempotent: the same call twice returns the same id, and a page
-- someone else imported first returns their sheet's id.
create function public.add_sheet(p_id uuid, p_estimate_id uuid, p_file_name text, p_size_bytes bigint, p_page_count int,
                                 p_page_no int, p_name text, p_page_box numeric[], p_page_rotate int, p_user_unit numeric,
                                 p_images jsonb)
returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  v_is_template boolean;
  v_drawing uuid;
  v_sheet uuid;
begin
  if not private.is_office() then
    raise exception 'office only' using errcode = '42501';
  end if;
  select is_template into v_is_template from public.estimates where id = p_estimate_id;
  if not found then
    raise exception 'estimate not found';
  end if;
  if v_is_template then
    raise exception 'templates have no drawings';
  end if;
  if p_page_no is null or p_page_no < 1 or p_page_no > p_page_count then
    raise exception 'page out of range';
  end if;
  if not exists (select 1 from storage.objects o
                 where o.bucket_id = 'drawings' and o.name = p_estimate_id::text || '/' || p_id::text || '/0/0_0') then
    raise exception 'sheet images not uploaded';
  end if;

  insert into public.takeoff_drawings (estimate_id, file_name, size_bytes, page_count)
    values (p_estimate_id, p_file_name, p_size_bytes, p_page_count)
    on conflict (estimate_id, file_name, size_bytes) do nothing;
  select id into strict v_drawing from public.takeoff_drawings
    where estimate_id = p_estimate_id and file_name = p_file_name and size_bytes = p_size_bytes;

  insert into public.takeoff_sheets (id, drawing_id, page_no, name, page_box, page_rotate, user_unit, images)
    values (p_id, v_drawing, p_page_no, p_name, p_page_box, p_page_rotate, p_user_unit, p_images)
    on conflict (drawing_id, page_no) do nothing;
  select id into strict v_sheet from public.takeoff_sheets where drawing_id = v_drawing and page_no = p_page_no;
  return v_sheet;
end $$;
revoke execute on function public.add_sheet(uuid, uuid, text, bigint, int, int, text, numeric[], int, numeric, jsonb) from public, anon;
grant execute on function public.add_sheet(uuid, uuid, text, bigint, int, int, text, numeric[], int, numeric, jsonb) to authenticated;
