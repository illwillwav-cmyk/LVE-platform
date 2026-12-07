-- Job plans with pins (spec 2026-12-05-lve-job-plans-pins-design.md). A job's sheets are its estimate's takeoff sheets
-- (the same tiles, referenced, never copied) and pages uploaded on the job; pins on them point at a task, a problem, a
-- photo or an RFI. Tech tables: geometry only, NO price, cost or total column, ever.

-- ============================================================================
-- 1. Who may do what. The pin functions below are security definer, and a definer reads jobs past RLS, so
--    private.can_see_job() would be true there for every job. These ask by role and by the caller's own rows instead.
-- ============================================================================

-- jobs_select's rule (20261115020000_supervisor.sql), for definer callers: office; a supervisor on an active job;
-- crew on a job that is not cancelled.
create function private.sees_job(p_job_id uuid) returns boolean
language sql stable security invoker set search_path = '' as $$
  select exists (select 1 from public.jobs j where j.id = p_job_id
                 and (private.is_office() or (j.status = 'active' and private.is_supervisor())
                      or (j.status <> 'cancelled' and private.is_on_job(j.id))))
$$;
-- Drop a task, problem or photo pin: anyone who sees the job, while it is active (complete and cancelled are read-only).
create function private.can_pin(p_job_id uuid) returns boolean
language sql stable security invoker set search_path = '' as $$
  select exists (select 1 from public.jobs j where j.id = p_job_id and j.status = 'active'
                 and (private.is_office() or private.is_supervisor() or private.is_on_job(j.id)))
$$;
-- Upload, rename, reorder, archive sheets: the office and the job's leads, while the job is active.
create function private.plans_editable(p_job_id uuid) returns boolean
language sql stable security invoker set search_path = '' as $$
  select (private.is_office() or private.is_supervisor())
         and exists (select 1 from public.jobs j where j.id = p_job_id and j.status = 'active')
$$;
revoke execute on function private.sees_job(uuid), private.can_pin(uuid), private.plans_editable(uuid) from public, anon;
grant execute on function private.sees_job(uuid), private.can_pin(uuid), private.plans_editable(uuid) to authenticated;

-- ============================================================================
-- 2. Tables
-- ============================================================================
create type public.plan_pin_kind as enum ('task', 'problem', 'photo', 'rfi');

create table public.job_plan_uploads (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  job_id uuid not null references public.jobs on delete cascade,
  file_name text not null default '',
  size_bytes bigint not null check (size_bytes > 0),   -- of the source file; nothing of that size is stored
  page_count int not null check (page_count > 0),
  unique (id, job_id)                                  -- so a sheet names an upload of its own job
);
create index job_plan_uploads_job_id_idx on public.job_plan_uploads (job_id);

create table public.job_sheets (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  job_id uuid not null references public.jobs on delete cascade,
  -- a takeoff drawing on a job's plans is not deleted (job_sheets_drawing_guard says why)
  takeoff_sheet_id uuid null references public.takeoff_sheets on delete restrict,
  upload_id uuid null,
  page_no int not null check (page_no >= 1),
  images jsonb not null,                                                               -- { tile, levels: [{ scale, width, height }] }
  page_box numeric(12,4)[] not null check (cardinality(page_box) = 4),                 -- as takeoff_sheets
  page_rotate smallint not null check (page_rotate in (0, 90, 180, 270)),
  rotation smallint not null default 0 check (rotation in (0, 90, 180, 270)),
  user_unit numeric(10,4) not null default 1 check (user_unit > 0),
  sheet_number text not null default '',
  title text not null default '',
  version int not null default 1,
  supersedes uuid null references public.job_sheets on delete set null,               -- unused until sheet revisions
  sort_order float8 not null default 0,
  archived boolean not null default false,
  foreign key (upload_id, job_id) references public.job_plan_uploads (id, job_id) on delete cascade,
  constraint job_sheets_source check (num_nonnulls(takeoff_sheet_id, upload_id) = 1),
  unique (job_id, takeoff_sheet_id),
  unique (upload_id, page_no),
  unique (id, job_id)
);
create index job_sheets_takeoff_sheet_id_idx on public.job_sheets (takeoff_sheet_id) where takeoff_sheet_id is not null;

create table public.plan_pins (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  created_by uuid not null default auth.uid() references public.profiles,
  job_id uuid not null,
  sheet_id uuid not null,
  x numeric not null,   -- page space, like takeoff marks: zoom and rotation never move a pin
  y numeric not null,
  kind public.plan_pin_kind not null,
  task_id uuid null,
  roadblock_id uuid null references public.roadblocks on delete cascade,
  -- deferred: a photo pin goes in first and its job_files row (which names the pin) right after
  job_file_id uuid null references public.job_files on delete cascade deferrable initially deferred,
  rfi_id uuid null references public.rfis on delete cascade,
  foreign key (sheet_id, job_id) references public.job_sheets (id, job_id) on delete cascade,
  foreign key (task_id, job_id) references public.tasks (id, job_id) on delete cascade,
  -- one kind is true, so exactly one target is set: the one the kind names
  constraint plan_pins_target check ((kind = 'task') = (task_id is not null) and (kind = 'problem') = (roadblock_id is not null)
                                     and (kind = 'photo') = (job_file_id is not null) and (kind = 'rfi') = (rfi_id is not null))
);
create index plan_pins_job_id_idx on public.plan_pins (job_id);
create index plan_pins_sheet_id_idx on public.plan_pins (sheet_id);
create index plan_pins_task_id_idx on public.plan_pins (task_id) where task_id is not null;
create index plan_pins_roadblock_id_idx on public.plan_pins (roadblock_id) where roadblock_id is not null;
create index plan_pins_job_file_id_idx on public.plan_pins (job_file_id) where job_file_id is not null;
create index plan_pins_rfi_id_idx on public.plan_pins (rfi_id) where rfi_id is not null;

alter table public.job_plan_uploads enable row level security;
alter table public.job_sheets enable row level security;
alter table public.plan_pins enable row level security;
create policy job_plan_uploads_select on public.job_plan_uploads for select to authenticated
  using (private.is_office() or private.can_see_job(job_id));
create policy job_plan_uploads_insert on public.job_plan_uploads for insert to authenticated
  with check (private.plans_editable(job_id));
-- rows are added by seed_job_sheets and add_job_sheet only
create policy job_sheets_select on public.job_sheets for select to authenticated
  using (private.is_office() or private.can_see_job(job_id));
create policy job_sheets_update on public.job_sheets for update to authenticated
  using (private.plans_editable(job_id)) with check (private.plans_editable(job_id));
-- pins are written by the functions below only (target and pin together)
create policy plan_pins_select on public.plan_pins for select to authenticated
  using (private.is_office() or private.can_see_job(job_id));

-- R10: drop default grants (incl. TRUNCATE) before granting what is needed
revoke all on public.job_plan_uploads, public.job_sheets, public.plan_pins from anon, authenticated;
grant select, insert on public.job_plan_uploads to authenticated;
grant select, update (sheet_number, title, sort_order, archived, rotation) on public.job_sheets to authenticated;
grant select on public.plan_pins to authenticated;

-- ============================================================================
-- 3. Tasks: everyone who sees a job sees all its tasks, so every task pin shows on the plan. Tasks hold no money.
--    tasks_update is unchanged: editing stays with the assigned, the leads and the office.
-- ============================================================================
drop policy tasks_select on public.tasks;
create policy tasks_select on public.tasks for select to authenticated
  using (private.is_office() or private.can_see_job(job_id));

-- ============================================================================
-- 4. Photo pins: a job photo whose parent is its pin, read by everyone who sees the job.
-- ============================================================================
alter table public.job_files add column plan_pin_id uuid null references public.plan_pins on delete cascade;
create index job_files_plan_pin_id_idx on public.job_files (plan_pin_id) where plan_pin_id is not null;
alter table public.job_files drop constraint job_files_photo_parent;
alter table public.job_files add constraint job_files_photo_parent
  check ((kind = 'photo') = (num_nonnulls(daily_report_id, job_note_id, material_request_id, roadblock_id, task_id, plan_pin_id) = 1));
-- 20261127232000_site_shared_job_history.sql's text, plus the plan photo arm; the uploader's own arm leaves plan photos
-- out, so they leave the crew with a cancelled job like the pin itself
drop policy job_files_select on public.job_files;
create policy job_files_select on public.job_files for select to authenticated using (
  private.is_office()
  or (kind = 'print' and private.can_see_job(job_id))
  or (kind = 'photo' and job_note_id is null and roadblock_id is null and task_id is null and plan_pin_id is null
      and uploaded_by = auth.uid())
  or (kind = 'photo' and job_note_id is not null and private.can_see_job(job_id))
  or (kind = 'photo' and roadblock_id is not null and exists (select 1 from public.roadblocks b where b.id = roadblock_id))
  or (kind = 'photo' and task_id is not null and private.is_assigned(task_id) and private.can_see_job(job_id))
  or (kind = 'photo' and plan_pin_id is not null and private.can_see_job(job_id))
  or (private.leads_job(job_id) and kind <> 'office')
  -- the site's other jobs: their prints, and the photos on their notes and daily reports
  or ((kind = 'print' or (kind = 'photo' and (job_note_id is not null or daily_report_id is not null)))
      and private.shares_site(job_id)));
-- <job>/plans/<uid>/<pin>/<file>, in the caller's own folder, on an active job they see (jobs read under its RLS).
-- The row is made by create_pinned_photo; job_files_tech_photo's path test never matches a plan photo.
create policy job_files_plan_photo_upload on storage.objects for insert to authenticated with check (
  bucket_id = 'job-files'
  and (storage.foldername(objects.name))[2] = 'plans'
  and (storage.foldername(objects.name))[3] = auth.uid()::text
  and exists (select 1 from public.jobs j where j.id::text = (storage.foldername(objects.name))[1] and j.status = 'active'));

-- ============================================================================
-- 5. Tiles in the drawings bucket. Job tiles: jobs/<job>/<sheet>/<level>/<col>_<row>. Text comparison on the folder,
--    not a uuid cast, so a malformed path is refused instead of raising. jobs and job_sheets are read under their RLS.
-- ============================================================================
create policy drawings_objects_job_select on storage.objects for select to authenticated using (
  bucket_id = 'drawings'
  and (((storage.foldername(objects.name))[1] = 'jobs'
        and exists (select 1 from public.jobs j where j.id::text = (storage.foldername(objects.name))[2]))
       -- a takeoff tile (<estimate>/<sheet>/...) of a sheet on a job the caller sees
       or exists (select 1 from public.job_sheets s where s.takeoff_sheet_id::text = (storage.foldername(objects.name))[2])));
create policy drawings_objects_job_insert on storage.objects for insert to authenticated with check (
  bucket_id = 'drawings'
  and (storage.foldername(objects.name))[1] = 'jobs'
  and exists (select 1 from public.jobs j where j.id::text = (storage.foldername(objects.name))[2] and private.plans_editable(j.id)));
-- as takeoff: a recorded sheet keeps its tiles, a cancelled import's go
create policy drawings_objects_job_delete on storage.objects for delete to authenticated using (
  bucket_id = 'drawings'
  and (storage.foldername(objects.name))[1] = 'jobs'
  and exists (select 1 from public.jobs j where j.id::text = (storage.foldername(objects.name))[2] and private.plans_editable(j.id))
  and not exists (select 1 from public.job_sheets s where s.id::text = (storage.foldername(objects.name))[3]));
-- 20261115240000_takeoff_hardening.sql's text, plus the same guard for a recorded job sheet's tiles
drop policy drawings_objects_delete on storage.objects;
create policy drawings_objects_delete on storage.objects for delete to authenticated
  using (bucket_id = 'drawings' and private.is_office()
         and not exists (select 1 from public.takeoff_sheets s where s.id::text = (storage.foldername(objects.name))[2])
         and not exists (select 1 from public.job_sheets s where s.id::text = (storage.foldername(objects.name))[3]));

-- ============================================================================
-- 6. A takeoff drawing on a job's plans stays (the foreign key would refuse too, with a less useful message).
--    The only takeoff change. Invoker: only the office deletes drawings, and the office reads every job sheet.
-- ============================================================================
create function private.job_sheets_drawing_guard() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if exists (select 1 from public.job_sheets js join public.takeoff_sheets s on s.id = js.takeoff_sheet_id
             where s.drawing_id = old.id) then
    raise exception 'This drawing is on a job''s plans.' using errcode = '23503';
  end if;
  return old;
end $$;
revoke execute on function private.job_sheets_drawing_guard() from public, anon;
create trigger takeoff_drawings_job_plans before delete on public.takeoff_drawings
  for each row execute function private.job_sheets_drawing_guard();

-- ============================================================================
-- 7. Functions. Definer: the crew cannot write sheets, tasks, assignments or pins directly, so each checks the caller
--    itself (raising 42501) and writes the target and its pin in one transaction. All return the pin's or sheet's id.
-- ============================================================================

-- Every takeoff sheet of the job's estimate not yet on the job. Runs on each Plans open, so drawings added to the
-- estimate later appear too. Returns how many were added.
create function public.seed_job_sheets(p_job uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_n int;
begin
  if not private.sees_job(p_job) then raise exception 'not on this job' using errcode = '42501'; end if;
  insert into public.job_sheets (job_id, takeoff_sheet_id, page_no, images, page_box, page_rotate, rotation, user_unit,
                                 sheet_number, sort_order)
    select p_job, s.id, s.page_no, s.images, s.page_box, s.page_rotate, s.rotation, s.user_unit, s.name,
           coalesce((select max(sort_order) from public.job_sheets where job_id = p_job), 0)
             + row_number() over (order by d.created_at, d.id, s.page_no)
    from public.jobs j
    join public.takeoff_drawings d on d.estimate_id = j.estimate_id
    join public.takeoff_sheets s on s.drawing_id = d.id
    where j.id = p_job and not exists (select 1 from public.job_sheets js where js.job_id = p_job and js.takeoff_sheet_id = s.id)
    on conflict (job_id, takeoff_sheet_id) do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end $$;

-- One imported page of a job upload, after its tiles are stored (add_sheet's shape). p_meta: images, page_box,
-- page_rotate, user_unit, sheet_number, title. Idempotent: the same page again returns the sheet already recorded.
create function public.add_job_sheet(p_job uuid, p_upload uuid, p_sheet_id uuid, p_page_no int, p_meta jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_pages int;
  v_sheet uuid;
begin
  if not private.plans_editable(p_job) then
    raise exception 'the office or the job''s leads, on an active job' using errcode = '42501';
  end if;
  select page_count into v_pages from public.job_plan_uploads where id = p_upload and job_id = p_job;
  if not found then raise exception 'upload not found'; end if;
  if p_page_no is null or p_page_no < 1 or p_page_no > v_pages then raise exception 'page out of range'; end if;
  if not exists (select 1 from storage.objects o
                 where o.bucket_id = 'drawings' and o.name = 'jobs/' || p_job::text || '/' || p_sheet_id::text || '/0/0_0') then
    raise exception 'sheet images not uploaded';
  end if;
  insert into public.job_sheets (id, job_id, upload_id, page_no, images, page_box, page_rotate, user_unit, sheet_number, title,
                                 sort_order)
    values (p_sheet_id, p_job, p_upload, p_page_no, p_meta -> 'images',
            array(select v::numeric from jsonb_array_elements_text(p_meta -> 'page_box') with ordinality as a(v, i) order by i),
            (p_meta ->> 'page_rotate')::smallint, coalesce((p_meta ->> 'user_unit')::numeric, 1),
            coalesce(p_meta ->> 'sheet_number', ''), coalesce(p_meta ->> 'title', ''),
            coalesce((select max(sort_order) from public.job_sheets where job_id = p_job), 0) + 1)
    on conflict (upload_id, page_no) do nothing;
  select id into strict v_sheet from public.job_sheets where upload_id = p_upload and page_no = p_page_no;
  return v_sheet;
end $$;

-- A hand-added task (no section), made by the caller, with its pin. A tech who drops it is assigned to it.
create function public.create_pinned_task(p_job uuid, p_sheet uuid, p_x numeric, p_y numeric, p_title text,
                                          p_description text default '', p_priority public.task_priority default 'normal',
                                          p_due date default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_task uuid;
  v_pin uuid;
begin
  if not private.can_pin(p_job) then raise exception 'you cannot pin on this job' using errcode = '42501'; end if;
  -- created_by is stamped from auth.uid() by tasks_stamp_maker
  insert into public.tasks (job_id, title, description, priority, due_date, sort_order)
    values (p_job, btrim(p_title), coalesce(p_description, ''), coalesce(p_priority, 'normal'), p_due,
            coalesce((select max(sort_order) from public.tasks where job_id = p_job), 0) + 1)
    returning id into v_task;
  if not (private.is_office() or private.is_supervisor()) then
    insert into public.task_assignees (task_id, job_id, user_id) values (v_task, p_job, auth.uid());
  end if;
  insert into public.plan_pins (job_id, sheet_id, x, y, kind, task_id) values (p_job, p_sheet, p_x, p_y, 'task', v_task)
    returning id into v_pin;
  return v_pin;
end $$;

-- A problem through report_roadblock (its triggers stamp the author and block the task, and refuse a Done task), with
-- roadblocks_insert's task rule asked here, since a definer passes RLS. A material roadblock comes from its request.
create function public.create_pinned_problem(p_job uuid, p_sheet uuid, p_x numeric, p_y numeric, p_kind public.roadblock_kind,
                                             p_reason text, p_task uuid default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_roadblock uuid;
  v_pin uuid;
begin
  if not private.can_pin(p_job) then raise exception 'you cannot pin on this job' using errcode = '42501'; end if;
  if p_kind is distinct from 'problem' then
    raise exception 'a material roadblock is raised from its request' using errcode = '22023';
  end if;
  if p_task is not null and not (private.is_assigned(p_task) or private.is_office() or private.leads_job(p_job)) then
    raise exception 'the task is not yours' using errcode = '42501';
  end if;
  v_roadblock := (public.report_roadblock(gen_random_uuid(), p_job, p_reason, p_task)).id;
  insert into public.plan_pins (job_id, sheet_id, x, y, kind, roadblock_id) values (p_job, p_sheet, p_x, p_y, 'problem', v_roadblock)
    returning id into v_pin;
  return v_pin;
end $$;

-- A photo already uploaded to <job>/plans/<uid>/<pin>/<file>: the pin takes the id its folder names, then the job
-- photo row names the pin.
create function public.create_pinned_photo(p_job uuid, p_sheet uuid, p_x numeric, p_y numeric, p_storage_path text,
                                           p_mime text, p_size bigint) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_dirs text[] := storage.foldername(p_storage_path);
  v_pin uuid;
  v_file uuid := gen_random_uuid();
begin
  if not private.can_pin(p_job) then raise exception 'you cannot pin on this job' using errcode = '42501'; end if;
  if cardinality(v_dirs) <> 4 or v_dirs[1] <> p_job::text or v_dirs[2] <> 'plans' or v_dirs[3] <> auth.uid()::text
     or v_dirs[4] !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise exception 'a plan photo goes in your own folder of this job''s plans' using errcode = '42501';
  end if;
  if not exists (select 1 from storage.objects o where o.bucket_id = 'job-files' and o.name = p_storage_path) then
    raise exception 'photo not uploaded';
  end if;
  v_pin := v_dirs[4]::uuid;
  insert into public.plan_pins (id, job_id, sheet_id, x, y, kind, job_file_id) values (v_pin, p_job, p_sheet, p_x, p_y, 'photo', v_file);
  insert into public.job_files (id, job_id, kind, file_name, storage_path, mime_type, size_bytes, plan_pin_id)
    values (v_file, p_job, 'photo', storage.filename(p_storage_path), p_storage_path, coalesce(p_mime, ''), coalesce(p_size, 0), v_pin);
  return v_pin;
end $$;

-- Office only (RFIs carry customer-facing details): an RFI of the job or of the job's estimate.
create function public.pin_rfi(p_job uuid, p_sheet uuid, p_x numeric, p_y numeric, p_rfi uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_pin uuid;
begin
  if not (private.is_office() and private.can_pin(p_job)) then
    raise exception 'the office pins RFIs, on an active job' using errcode = '42501';
  end if;
  if not exists (select 1 from public.rfis r join public.jobs j on j.id = p_job
                 where r.id = p_rfi and (r.job_id = j.id or r.estimate_id = j.estimate_id)) then
    raise exception 'rfi is not on this job';
  end if;
  insert into public.plan_pins (job_id, sheet_id, x, y, kind, rfi_id) values (p_job, p_sheet, p_x, p_y, 'rfi', p_rfi)
    returning id into v_pin;
  return v_pin;
end $$;

-- Move or delete: the office, the job's leads or the pin's maker, on an active job they see. One refusal for "no such
-- pin" and "not yours", so a pin of another job is not confirmed.
create function private.pin_writable(p_pin uuid) returns boolean
language sql stable security invoker set search_path = '' as $$
  select exists (select 1 from public.plan_pins p where p.id = p_pin and private.can_pin(p.job_id)
                 and (private.is_office() or private.leads_job(p.job_id) or p.created_by = auth.uid()))
$$;
revoke execute on function private.pin_writable(uuid) from public, anon;

create function public.move_pin(p_pin uuid, p_x numeric, p_y numeric) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.pin_writable(p_pin) then raise exception 'you cannot move this pin' using errcode = '42501'; end if;
  update public.plan_pins set x = p_x, y = p_y where id = p_pin;
end $$;

-- The pin only; its task, problem or RFI stays. A photo pin's photo row goes with it (the pin is its parent).
create function public.delete_pin(p_pin uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.pin_writable(p_pin) then raise exception 'you cannot delete this pin' using errcode = '42501'; end if;
  delete from public.plan_pins where id = p_pin;
end $$;

-- RFI pins for the field: number, subject and status only (rfis is office-only).
create function public.job_rfi_pins(p_job uuid)
returns table (pin_id uuid, number text, subject text, status public.rfi_status)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.sees_job(p_job) then raise exception 'not on this job' using errcode = '42501'; end if;
  return query select p.id, r.number, r.subject, r.status from public.plan_pins p join public.rfis r on r.id = p.rfi_id
    where p.job_id = p_job order by p.created_at, p.id;
end $$;

revoke execute on function public.seed_job_sheets(uuid), public.add_job_sheet(uuid, uuid, uuid, int, jsonb),
  public.create_pinned_task(uuid, uuid, numeric, numeric, text, text, public.task_priority, date),
  public.create_pinned_problem(uuid, uuid, numeric, numeric, public.roadblock_kind, text, uuid),
  public.create_pinned_photo(uuid, uuid, numeric, numeric, text, text, bigint),
  public.pin_rfi(uuid, uuid, numeric, numeric, uuid), public.move_pin(uuid, numeric, numeric), public.delete_pin(uuid),
  public.job_rfi_pins(uuid) from public, anon;
grant execute on function public.seed_job_sheets(uuid), public.add_job_sheet(uuid, uuid, uuid, int, jsonb),
  public.create_pinned_task(uuid, uuid, numeric, numeric, text, text, public.task_priority, date),
  public.create_pinned_problem(uuid, uuid, numeric, numeric, public.roadblock_kind, text, uuid),
  public.create_pinned_photo(uuid, uuid, numeric, numeric, text, text, bigint),
  public.pin_rfi(uuid, uuid, numeric, numeric, uuid), public.move_pin(uuid, numeric, numeric), public.delete_pin(uuid),
  public.job_rfi_pins(uuid) to authenticated;

-- ============================================================================
-- 8. 20261127232000_site_shared_job_history.sql's site_other_jobs gated on can_see_job, which is true for every job
--    inside a definer, so any signed-in user listed the jobs at any job's site. Same function, gate on sees_job.
-- ============================================================================
-- The other jobs at this job's site, for the crew's "Other jobs at this site": crew-safe columns only (no money),
-- and only to someone who can see this job.
create or replace function public.site_other_jobs(p_job_id uuid)
returns table (id uuid, job_number int, phase_no int, title text, status public.job_status)
language sql stable security definer set search_path = '' as $$
  select o.id, o.job_number, o.phase_no, o.title, o.status
  from public.jobs j
  join public.jobs o on o.property_id = j.property_id and o.id <> j.id and o.status <> 'cancelled'
  where j.id = p_job_id and (private.is_office() or private.sees_job(p_job_id))
  order by o.job_number desc, o.phase_no nulls first
$$;
revoke execute on function public.site_other_jobs(uuid) from public, anon;
grant execute on function public.site_other_jobs(uuid) to authenticated;
