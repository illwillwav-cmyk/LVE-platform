-- Stage 4: in-app notices. Written by triggers in the same transaction as the event they tell of, so none is lost
-- and a refused event leaves none. A notice holds a kind, a status code and links, never words: the bell writes
-- the sentence from the linked rows, read under the reader's own row-level security.
-- A tech table: NO price, cost or total column, ever.

create type public.notification_kind as enum ('roadblock_raised', 'roadblock_resolved', 'request_status',
  'guide_submitted', 'guide_decided', 'guide_review_requested', 'guide_review_closed');

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default clock_timestamp(),   -- not now(): notices of one transaction keep their order
  recipient_id uuid null references public.profiles on delete cascade,
  to_leads boolean not null default false,
  kind public.notification_kind not null,
  detail text not null default '' check (detail ~ '^[a-z_]{0,20}$'),
  actor_id uuid not null default auth.uid() references public.profiles on delete cascade,   -- stamped by trigger
  actor_name text not null default '',                                                      -- stamped by trigger
  job_id uuid null references public.jobs on delete cascade,
  roadblock_id uuid null references public.roadblocks on delete cascade,
  material_request_id uuid null references public.material_requests on delete cascade,
  constraint notifications_one_audience check ((recipient_id is not null) <> to_leads)
);
create index notifications_recipient_idx on public.notifications (recipient_id, created_at);
create index notifications_leads_idx on public.notifications (created_at) where to_leads;

create table public.notification_reads (
  notification_id uuid not null references public.notifications on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles on delete cascade,
  read_at timestamptz not null default now(),
  primary key (notification_id, user_id)
);

create function private.stamp_actor() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  new.actor_id := auth.uid();
  new.actor_name := coalesce((select full_name from public.profiles where id = auth.uid()), '');
  return new;
end $$;
revoke execute on function private.stamp_actor() from public, anon;
create trigger notifications_stamp_actor before insert on public.notifications
  for each row execute function private.stamp_actor();

alter table public.notifications enable row level security;
-- the joined-after cut lives here, so the bell's list, its count and any later reader agree
create policy notifications_select on public.notifications for select to authenticated using (
  recipient_id = auth.uid()
  or (to_leads and (private.is_office() or private.is_supervisor())
      and created_at >= (select p.created_at from public.profiles p where p.id = auth.uid())));
-- the leads write any notice; anyone else only "I raised this roadblock"
create policy notifications_insert on public.notifications for insert to authenticated with check (
  actor_id = auth.uid() and (private.is_office() or private.is_supervisor()
    or (to_leads and kind = 'roadblock_raised'
        and exists (select 1 from public.roadblocks r where r.id = roadblock_id and r.author_id = auth.uid()))));
revoke all on public.notifications from anon, authenticated;   -- R10
grant select, insert on public.notifications to authenticated;   -- no update, no delete, for anyone

alter table public.notification_reads enable row level security;
create policy notification_reads_select on public.notification_reads for select to authenticated using (user_id = auth.uid());
create policy notification_reads_insert on public.notification_reads for insert to authenticated with check (
  user_id = auth.uid() and exists (select 1 from public.notifications n where n.id = notification_id));
revoke all on public.notification_reads from anon, authenticated;   -- R10
grant select, insert on public.notification_reads to authenticated;

-- A roadblock raised tells the leads; a problem resolved tells the tech who raised it.
-- (A material roadblock's resolution is told by the request's own notice.)
create function private.notify_roadblock() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if auth.uid() is null then return null; end if;   -- a migration or the service role: no actor, no notice
  if tg_op = 'INSERT' then
    insert into public.notifications (to_leads, kind, job_id, roadblock_id)
      values (true, 'roadblock_raised', new.job_id, new.id);
  elsif new.status = 'resolved' and old.status = 'open' and new.kind = 'problem' and new.author_id <> auth.uid() then
    insert into public.notifications (recipient_id, kind, job_id, roadblock_id)
      values (new.author_id, 'roadblock_resolved', new.job_id, new.id);
  end if;
  return null;
end $$;
revoke execute on function private.notify_roadblock() from public, anon;
create trigger roadblocks_notify after insert or update of status on public.roadblocks
  for each row execute function private.notify_roadblock();

-- A request's status changed tells the tech who asked.
create function private.notify_request_status() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if auth.uid() is null or new.status = old.status or new.author_id = auth.uid() then return null; end if;
  insert into public.notifications (recipient_id, kind, detail, job_id, material_request_id)
    values (new.author_id, 'request_status', new.status::text, new.job_id, new.id);
  return null;
end $$;
revoke execute on function private.notify_request_status() from public, anon;
create trigger material_requests_notify after update of status on public.material_requests
  for each row execute function private.notify_request_status();

-- the caller's unread notices of the last 90 days, not counting their own actions (RLS applies the joined-after cut)
create function public.unread_notification_count() returns int
language sql stable security invoker set search_path = '' as $$
  select count(*)::int from public.notifications n
  where n.actor_id <> auth.uid() and n.created_at > now() - interval '90 days'
    and not exists (select 1 from public.notification_reads r where r.notification_id = n.id and r.user_id = auth.uid())
$$;
revoke execute on function public.unread_notification_count() from public, anon;
grant execute on function public.unread_notification_count() to authenticated;

-- p_ids null = every notice the caller can read; returns how many were newly marked
create function public.mark_notifications_read(p_ids uuid[] default null) returns int
language plpgsql security invoker set search_path = '' as $$
declare
  v_count int;
begin
  insert into public.notification_reads (notification_id)
    select n.id from public.notifications n where p_ids is null or n.id = any(p_ids)
    on conflict do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end $$;
revoke execute on function public.mark_notifications_read(uuid[]) from public, anon;
grant execute on function public.mark_notifications_read(uuid[]) to authenticated;
