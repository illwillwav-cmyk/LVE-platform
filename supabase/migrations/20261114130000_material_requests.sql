-- Material requests from the field. A tech table: NO price, cost or total column, ever; quantity is its only number.
-- The seam for purchase orders.

alter table public.job_materials add constraint job_materials_id_job_id_key unique (id, job_id);   -- so a request can only name a row of its own job

create type public.material_request_status as enum ('requested', 'ordered', 'delivered', 'declined');

create table public.material_requests (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  job_id uuid not null references public.jobs on delete cascade,
  author_id uuid not null references public.profiles,   -- stamped by trigger
  author_name text not null default '',                 -- stamped by trigger
  job_material_id uuid null,
  description text not null check (btrim(description) <> ''),
  unit text not null default '',
  quantity numeric(14,4) not null check (quantity > 0),
  needed_by date null,
  note text not null default '',
  status public.material_request_status not null default 'requested',
  status_note text not null default '',
  status_changed_at timestamptz null,
  status_changed_by_name text not null default '',
  foreign key (job_material_id, job_id) references public.job_materials (id, job_id),
  constraint material_requests_declined_reason check (status <> 'declined' or btrim(status_note) <> '')
);
create index material_requests_job_id_idx on public.material_requests (job_id);
create index material_requests_author_id_idx on public.material_requests (author_id);
create index material_requests_status_idx on public.material_requests (status);

create trigger material_requests_stamp before insert on public.material_requests
  for each row execute function private.stamp_author();

-- A request is sent once. Afterwards only its status and the status note move, and who moved them is stamped.
create function private.guard_material_request() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  -- name what may change and freeze the rest, the id and any later column included (the shape of guard_task_update)
  if to_jsonb(new) - array['status', 'status_note', 'status_changed_at', 'status_changed_by_name']
     is distinct from to_jsonb(old) - array['status', 'status_note', 'status_changed_at', 'status_changed_by_name'] then
    raise exception 'a request is not edited; only its status changes' using errcode = '42501';
  end if;
  if (new.status, new.status_note) is distinct from (old.status, old.status_note) then
    new.status_changed_at := clock_timestamp();
    new.status_changed_by_name := coalesce((select full_name from public.profiles where id = auth.uid()), '');
  else
    new.status_changed_at := old.status_changed_at;
    new.status_changed_by_name := old.status_changed_by_name;
  end if;
  return new;
end $$;
revoke execute on function private.guard_material_request() from public, anon;
create trigger material_requests_guard before update on public.material_requests
  for each row execute function private.guard_material_request();

alter table public.material_requests enable row level security;
create policy material_requests_select on public.material_requests for select to authenticated
  using (private.is_office() or author_id = auth.uid());
-- One arm, no office exception: whoever files a request files it as themselves (the stamp trigger), on a job they can see,
-- with no status set. A status is only ever set by an update, which stamps who and when.
create policy material_requests_insert on public.material_requests for insert to authenticated with check (
  author_id = auth.uid() and private.can_see_job(job_id)
  and status = 'requested' and status_note = '' and status_changed_at is null and status_changed_by_name = '');
create policy material_requests_update on public.material_requests for update to authenticated
  using (private.is_office()) with check (private.is_office());

revoke all on public.material_requests from anon, authenticated;   -- R10
grant select, insert, update on public.material_requests to authenticated;   -- a request is never deleted

-- a photo can now hang on a request too
alter table public.job_files add column material_request_id uuid null references public.material_requests;
alter table public.job_files drop constraint job_files_photo_parent;
alter table public.job_files add constraint job_files_photo_parent
  check ((kind = 'photo') = (num_nonnulls(daily_report_id, job_note_id, material_request_id) = 1));
-- job_files_select is not touched: a request's photo has no job_note_id, so its uploader and the office read it.
drop policy job_files_tech_photo on public.job_files;
create policy job_files_tech_photo on public.job_files for insert to authenticated with check (
  kind = 'photo' and uploaded_by = auth.uid() and private.can_see_job(job_id)
  and storage_path like job_id::text || '/reports/' || auth.uid()::text || '/'
        || coalesce(daily_report_id, job_note_id, material_request_id)::text || '/%'
  and (exists (select 1 from public.daily_reports r
               where r.id = daily_report_id and r.author_id = auth.uid() and r.job_id = job_files.job_id)
    or exists (select 1 from public.job_notes n
               where n.id = job_note_id and n.author_id = auth.uid() and n.job_id = job_files.job_id)
    or exists (select 1 from public.material_requests m
               where m.id = material_request_id and m.author_id = auth.uid() and m.job_id = job_files.job_id)));
