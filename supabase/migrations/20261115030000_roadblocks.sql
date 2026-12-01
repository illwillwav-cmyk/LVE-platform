-- Stage 4: roadblocks. A reason a task cannot go on, raised by anyone on the job, resolved only by the leads.
-- A tech table: NO price, cost or total column, ever.
-- (The rule that Blocked needs an open roadblock is not here: it lands with the screens that ask why.)

create type public.roadblock_kind as enum ('problem', 'material');
create type public.roadblock_status as enum ('open', 'resolved');

alter table public.material_requests add constraint material_requests_id_job_id_key unique (id, job_id);   -- so a roadblock names a request of its own job

create table public.roadblocks (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  job_id uuid not null references public.jobs on delete cascade,
  task_id uuid null,
  kind public.roadblock_kind not null default 'problem',
  material_request_id uuid null unique,
  author_id uuid not null references public.profiles,   -- stamped by trigger
  author_name text not null default '',                 -- stamped by trigger
  reason text not null check (btrim(reason) <> ''),
  task_status_before public.task_status null,           -- stamped by trigger from the task; put back on resolve
  status public.roadblock_status not null default 'open',
  resolution_note text not null default '',
  resolved_at timestamptz null,
  resolved_by_name text not null default '',
  foreign key (task_id, job_id) references public.tasks (id, job_id) on delete set null (task_id),
  foreign key (material_request_id, job_id) references public.material_requests (id, job_id) on delete cascade,
  constraint roadblocks_material_link check ((kind = 'material') = (material_request_id is not null)),
  constraint roadblocks_resolved check ((status = 'resolved') = (resolved_at is not null)
                                        and (status = 'open' or btrim(resolution_note) <> ''))
);
create index roadblocks_job_id_idx on public.roadblocks (job_id);
create index roadblocks_open_task_id_idx on public.roadblocks (task_id) where status = 'open';
create index roadblocks_problem_created_at_idx on public.roadblocks (created_at) where kind = 'problem';

-- named a_ and b_: same-event triggers fire in name order, so the author is stamped first
create trigger roadblocks_a_stamp_author before insert on public.roadblocks
  for each row execute function private.stamp_author();

-- A roadblock is born open, and what its task goes back to is read from the task, never sent:
-- a forged 'done' must never be put back on resolve.
create function private.stamp_roadblock() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare
  v_task_status public.task_status;
begin
  new.status := 'open';
  new.resolution_note := '';
  new.resolved_at := null;
  new.resolved_by_name := '';
  if new.task_id is null then
    new.task_status_before := null;
  else
    v_task_status := (select status from public.tasks where id = new.task_id);
    if v_task_status = 'blocked' then
      -- already Blocked by an open roadblock: remember what it was before that one
      new.task_status_before := coalesce((select task_status_before from public.roadblocks
                                          where task_id = new.task_id and status = 'open'
                                          order by created_at limit 1), 'in_progress');
    else
      new.task_status_before := v_task_status;
    end if;
  end if;
  return new;
end $$;
revoke execute on function private.stamp_roadblock() from public, anon;
create trigger roadblocks_b_stamp before insert on public.roadblocks
  for each row execute function private.stamp_roadblock();

-- Raised once, then only resolved, once; who and when are stamped.
create function private.guard_roadblock_update() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if old.status = 'resolved' then
    raise exception 'a resolved roadblock is not changed' using errcode = '42501';
  end if;
  if to_jsonb(new) - array['status', 'resolution_note', 'resolved_at', 'resolved_by_name']
     is distinct from to_jsonb(old) - array['status', 'resolution_note', 'resolved_at', 'resolved_by_name'] then
    raise exception 'a roadblock is not edited; it is resolved' using errcode = '42501';
  end if;
  if new.status = 'resolved' then
    new.resolved_at := clock_timestamp();
    new.resolved_by_name := coalesce((select full_name from public.profiles where id = auth.uid()), '');
  else
    new.resolved_at := null;
    new.resolved_by_name := '';
  end if;
  return new;
end $$;
revoke execute on function private.guard_roadblock_update() from public, anon;
create trigger roadblocks_guard before update on public.roadblocks
  for each row execute function private.guard_roadblock_update();

-- The last open roadblock on a task resolved: the task goes back to what it was, if it is still Blocked.
create function private.after_roadblock_resolved() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if new.status = 'resolved' and new.task_id is not null
     and not exists (select 1 from public.roadblocks where task_id = new.task_id and status = 'open') then
    update public.tasks set status = coalesce(new.task_status_before, 'in_progress')
      where id = new.task_id and status = 'blocked';
  end if;
  return null;
end $$;
revoke execute on function private.after_roadblock_resolved() from public, anon;
create trigger roadblocks_after_resolve after update of status on public.roadblocks
  for each row execute function private.after_roadblock_resolved();

-- Delivered or declined material closes the request, so it clears its roadblock. Back to Requested does not reopen it.
-- status_note is required for declined (material_requests_declined_reason), so the note is never just "Declined: ".
create function private.resolve_material_roadblock() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if new.status in ('delivered', 'declined') and old.status is distinct from new.status then
    update public.roadblocks set status = 'resolved',
      resolution_note = case new.status when 'delivered' then 'Material delivered' else 'Declined: ' || new.status_note end
      where material_request_id = new.id and status = 'open';
  end if;
  return null;
end $$;
revoke execute on function private.resolve_material_roadblock() from public, anon;
create trigger material_requests_resolve_roadblock after update of status on public.material_requests
  for each row execute function private.resolve_material_roadblock();

alter table public.roadblocks enable row level security;
-- problems: everyone on the job, like notes; material: the tech who asked and the leads, like the request itself
create policy roadblocks_select on public.roadblocks for select to authenticated using (
  private.is_office()
  or (private.can_see_job(job_id) and (kind = 'problem' or author_id = auth.uid() or private.is_supervisor())));
create policy roadblocks_insert on public.roadblocks for insert to authenticated with check (
  author_id = auth.uid() and private.can_see_job(job_id)
  and (task_id is null or private.is_assigned(task_id) or private.is_office() or private.is_supervisor())
  and (material_request_id is null
       or exists (select 1 from public.material_requests m where m.id = material_request_id and m.author_id = auth.uid())));
create policy roadblocks_update on public.roadblocks for update to authenticated
  using (private.is_office() or (private.is_supervisor() and private.can_see_job(job_id)))
  with check (private.is_office() or (private.is_supervisor() and private.can_see_job(job_id)));

revoke all on public.roadblocks from anon, authenticated;   -- R10
grant select, insert, update on public.roadblocks to authenticated;   -- no delete, for anyone

-- Raise a roadblock and Block its task in one transaction: a refused status change (a Done task) takes the
-- roadblock back with it. A retry with the same id raises 23505 and changes nothing.
create function public.report_roadblock(p_id uuid, p_job_id uuid, p_reason text, p_task_id uuid default null,
                                        p_material_request_id uuid default null) returns public.roadblocks
language plpgsql security invoker set search_path = '' as $$
declare
  v_row public.roadblocks;
begin
  if p_material_request_id is not null and p_task_id is null then
    raise exception 'material needed blocks a task: pick which one' using errcode = '22023';
  end if;
  insert into public.roadblocks (id, job_id, task_id, kind, material_request_id, reason)
    values (p_id, p_job_id, p_task_id,
            case when p_material_request_id is null then 'problem' else 'material' end::public.roadblock_kind,
            p_material_request_id, btrim(p_reason))
    returning * into v_row;
  if p_task_id is not null then
    update public.tasks set status = 'blocked' where id = p_task_id and status <> 'blocked';
  end if;
  return v_row;
end $$;
revoke execute on function public.report_roadblock(uuid, uuid, text, uuid, uuid) from public, anon;
grant execute on function public.report_roadblock(uuid, uuid, text, uuid, uuid) to authenticated;

-- a photo can now hang on a roadblock too
alter table public.job_files add column roadblock_id uuid null references public.roadblocks on delete cascade;
alter table public.job_files drop constraint job_files_photo_parent;
alter table public.job_files add constraint job_files_photo_parent
  check ((kind = 'photo') = (num_nonnulls(daily_report_id, job_note_id, material_request_id, roadblock_id) = 1));
-- 20261115020000_supervisor.sql's text, plus a roadblock's photo read under roadblocks_select, so it is seen exactly
-- by who sees its roadblock (the uploader's own arm leaves roadblock photos out: none on a cancelled job, like a note's)
drop policy job_files_select on public.job_files;
create policy job_files_select on public.job_files for select to authenticated using (
  private.is_office()
  or (kind = 'print' and private.can_see_job(job_id))
  or (kind = 'photo' and job_note_id is null and roadblock_id is null and uploaded_by = auth.uid())
  or (kind = 'photo' and job_note_id is not null and private.can_see_job(job_id))
  or (kind = 'photo' and roadblock_id is not null and exists (select 1 from public.roadblocks b where b.id = roadblock_id))
  or (private.is_supervisor() and kind <> 'office' and private.can_see_job(job_id)));
drop policy job_files_tech_photo on public.job_files;
create policy job_files_tech_photo on public.job_files for insert to authenticated with check (
  kind = 'photo' and uploaded_by = auth.uid() and private.can_see_job(job_id)
  and storage_path like job_id::text || '/reports/' || auth.uid()::text || '/'
        || coalesce(daily_report_id, job_note_id, material_request_id, roadblock_id)::text || '/%'
  and (exists (select 1 from public.daily_reports r
               where r.id = daily_report_id and r.author_id = auth.uid() and r.job_id = job_files.job_id)
    or exists (select 1 from public.job_notes n
               where n.id = job_note_id and n.author_id = auth.uid() and n.job_id = job_files.job_id)
    or exists (select 1 from public.material_requests m
               where m.id = material_request_id and m.author_id = auth.uid() and m.job_id = job_files.job_id)
    or exists (select 1 from public.roadblocks b
               where b.id = roadblock_id and b.author_id = auth.uid() and b.job_id = job_files.job_id)));
