-- Stage 4: From the field. What the crew learns waits here for the leads to turn into a guide: a daily report's team
-- note, a tip sent to the guide, and the roadblocks, notes and task photos a lead marked useful. Leads only: a tech
-- reads none of it (a tech's own report puts its team note here through a trigger, and that is all a tech writes).

create type public.field_source as enum ('roadblock', 'note', 'report', 'comment', 'task_photo');

alter table public.daily_reports add column team_note text not null default '';
alter table public.roadblocks add column category public.guide_category null,
  add column guide_id uuid null references public.guides on delete set null;

create table public.guide_queue (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  source public.field_source not null,
  roadblock_id uuid null unique references public.roadblocks on delete cascade,
  job_note_id uuid null unique references public.job_notes on delete cascade,
  daily_report_id uuid null unique references public.daily_reports on delete cascade,
  guide_comment_id uuid null unique references public.guide_comments on delete cascade,
  job_file_id uuid null unique references public.job_files on delete cascade,
  added_by uuid null default auth.uid() references public.profiles,   -- stamped; null only for this migration's backfill
  added_by_name text not null default '',                             -- stamped
  status text not null default 'open' check (status in ('open', 'used', 'dismissed')),
  guide_id uuid null references public.guides on delete set null,
  decided_at timestamptz null,
  check (num_nonnulls(roadblock_id, job_note_id, daily_report_id, guide_comment_id, job_file_id) = 1),
  check (source::text = case when roadblock_id is not null then 'roadblock' when job_note_id is not null then 'note'
         when daily_report_id is not null then 'report' when guide_comment_id is not null then 'comment' else 'task_photo' end)
);
create index guide_queue_open_idx on public.guide_queue (created_at) where status = 'open';

-- Who added it is the database's; with nobody signed in (the backfill below) the row keeps what it was given.
create function private.stamp_guide_queue() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if auth.uid() is not null then
    new.added_by := auth.uid();
    new.added_by_name := coalesce((select full_name from public.profiles where id = auth.uid()), '');
  end if;
  new.decided_at := case when new.status = 'open' then null else clock_timestamp() end;
  return new;
end $$;
revoke execute on function private.stamp_guide_queue() from public, anon;
create trigger guide_queue_stamp before insert on public.guide_queue
  for each row execute function private.stamp_guide_queue();

-- An item is decided, never rewritten: only status and guide_id change; when it was decided is stamped.
create function private.guard_guide_queue_update() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if to_jsonb(new) - array['status', 'guide_id', 'decided_at'] is distinct from to_jsonb(old) - array['status', 'guide_id', 'decided_at'] then
    raise exception 'a queue item is not rewritten' using errcode = '42501';
  end if;
  new.decided_at := case when new.status = 'open' then null when old.status = 'open' then clock_timestamp() else old.decided_at end;
  return new;
end $$;
revoke execute on function private.guard_guide_queue_update() from public, anon;
create trigger guide_queue_guard before update on public.guide_queue
  for each row execute function private.guard_guide_queue_update();

alter table public.guide_queue enable row level security;
create policy guide_queue_select on public.guide_queue for select to authenticated
  using (private.is_office() or private.is_supervisor());
create policy guide_queue_insert on public.guide_queue for insert to authenticated with check (
  added_by = auth.uid() and (private.is_office() or private.is_supervisor()
    or (source = 'report' and exists (select 1 from public.daily_reports r
        where r.id = daily_report_id and r.author_id = auth.uid() and btrim(r.team_note) <> ''))));
create policy guide_queue_update on public.guide_queue for update to authenticated
  using (private.is_office() or private.is_supervisor())
  with check (private.is_office() or private.is_supervisor());

revoke all on public.guide_queue from anon, authenticated;   -- R10
grant select, insert, update on public.guide_queue to authenticated;

-- A team note goes to From the field as the report is filed.
create function private.queue_team_note() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if btrim(new.team_note) <> '' then
    insert into public.guide_queue (source, daily_report_id) values ('report', new.id);
  end if;
  return null;
end $$;
revoke execute on function private.queue_team_note() from public, anon;
create trigger daily_reports_queue_team_note after insert on public.daily_reports
  for each row execute function private.queue_team_note();

-- A tip sent to the guide (Add to guide) goes to From the field.
create function private.queue_promoted_tip() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if new.promoted_at is not null and old.promoted_at is null then
    insert into public.guide_queue (source, guide_comment_id) values ('comment', new.id) on conflict (guide_comment_id) do nothing;
  end if;
  return null;
end $$;
revoke execute on function private.queue_promoted_tip() from public, anon;
create trigger guide_comments_queue_promoted after update of promoted_at on public.guide_comments
  for each row execute function private.queue_promoted_tip();

-- Roadblocks: as before (Tasks 4 and the task-delete fix), and the leads may also file one under a category and a guide,
-- open or resolved. A resolved roadblock's status, note and reason still never change.
create or replace function private.guard_roadblock_update() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if old.task_id is not null and new.task_id is null
     and to_jsonb(new) - 'task_id' = to_jsonb(old) - 'task_id'
     and not exists (select 1 from public.tasks where id = old.task_id) then
    return new;
  end if;
  if old.status = 'resolved' then
    if to_jsonb(new) - array['category', 'guide_id'] is distinct from to_jsonb(old) - array['category', 'guide_id'] then
      raise exception 'a resolved roadblock is not changed' using errcode = '42501';
    end if;
    return new;
  end if;
  if to_jsonb(new) - array['status', 'resolution_note', 'resolved_at', 'resolved_by_name', 'category', 'guide_id']
     is distinct from to_jsonb(old) - array['status', 'resolution_note', 'resolved_at', 'resolved_by_name', 'category', 'guide_id'] then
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

-- Tips already sent to the guide before this existed.
insert into public.guide_queue (source, guide_comment_id, added_by, added_by_name)
  select 'comment', c.id, null, c.promoted_by_name from public.guide_comments c where c.promoted_at is not null
  on conflict (guide_comment_id) do nothing;
