-- Many people on one job walk (design 2026-12-09-lve-walk-multi-assignee). job_walk_assignees is the list; a tech (or
-- anyone) on it reads and edits the walk as the single assignee did in 20261209020000, with the same limits. Only the
-- office and supervisors change the list. visit_assignee_id stays (not read by the app any more); a write to it, from a
-- tab still on the old app, is mirrored into the list.

-- ============================================================================
-- 1. The list
-- ============================================================================
-- A key of its own: Realtime sends deletes to everyone with only the key, so (walk, person) must not be it.
create table public.job_walk_assignees (
  id uuid primary key default gen_random_uuid(),
  walk_id uuid not null references public.job_walks on delete cascade,
  user_id uuid not null references public.profiles on delete cascade,
  created_at timestamptz not null default now(),
  assigned_by uuid null default auth.uid() references public.profiles on delete set null,
  unique (walk_id, user_id)
);
create index job_walk_assignees_user_idx on public.job_walk_assignees (user_id);

insert into public.job_walk_assignees (walk_id, user_id)
  select id, visit_assignee_id from public.job_walks where visit_assignee_id is not null;

-- Security definer: the walk policies read the list and the list's policy reads it again, without recursing.
create function private.is_walk_assignee(p_walk uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.job_walk_assignees a where a.walk_id = p_walk and a.user_id = auth.uid())
$$;
revoke execute on function private.is_walk_assignee(uuid) from public, anon;
grant execute on function private.is_walk_assignee(uuid) to authenticated;

alter table public.job_walk_assignees enable row level security;
revoke all on public.job_walk_assignees from anon, authenticated;
grant select, insert, delete on public.job_walk_assignees to authenticated;   -- no update: a row is added or removed

create policy job_walk_assignees_read on public.job_walk_assignees for select to authenticated
  using (private.is_office() or private.is_supervisor() or private.is_walk_assignee(walk_id));
create policy job_walk_assignees_add on public.job_walk_assignees for insert to authenticated
  with check ((private.is_office() or private.is_supervisor()) and assigned_by = auth.uid());
create policy job_walk_assignees_remove on public.job_walk_assignees for delete to authenticated
  using (private.is_office() or private.is_supervisor());

-- ============================================================================
-- 2. The assignee rules of 20261209020000, now for everyone on the list
-- ============================================================================
drop policy job_walks_assignee_select on public.job_walks;
drop policy job_walks_assignee_update on public.job_walks;
drop policy job_walk_items_assignee_read on public.job_walk_items;
drop policy job_walk_items_assignee_write on public.job_walk_items;
drop policy job_walk_photos_assignee_read on public.job_walk_photos;
drop policy job_walk_photos_assignee_write on public.job_walk_photos;
drop policy job_walk_photos_storage_assignee on storage.objects;

create policy job_walks_assignee_select on public.job_walks for select to authenticated
  using (private.is_walk_assignee(id));
create policy job_walks_assignee_update on public.job_walks for update to authenticated
  using (private.is_walk_assignee(id)) with check (private.is_walk_assignee(id));

create policy job_walk_items_assignee_read on public.job_walk_items for select to authenticated
  using (private.is_walk_assignee(walk_id));
create policy job_walk_items_assignee_write on public.job_walk_items for all to authenticated
  using (private.is_walk_assignee(walk_id) and exists (select 1 from public.job_walks w where w.id = walk_id and w.status <> 'converted'))
  with check (private.is_walk_assignee(walk_id) and exists (select 1 from public.job_walks w where w.id = walk_id and w.status <> 'converted'));
create policy job_walk_photos_assignee_read on public.job_walk_photos for select to authenticated
  using (private.is_walk_assignee(walk_id));
-- a photo's item is on the same walk
create policy job_walk_photos_assignee_write on public.job_walk_photos for all to authenticated
  using (private.is_walk_assignee(walk_id) and exists (select 1 from public.job_walks w where w.id = walk_id and w.status <> 'converted'))
  with check (private.is_walk_assignee(walk_id) and exists (select 1 from public.job_walks w where w.id = walk_id and w.status <> 'converted')
              and (walk_item_id is null or exists (select 1 from public.job_walk_items i where i.id = walk_item_id and i.walk_id = job_walk_photos.walk_id)));

-- Files live under <walk id>/…; text compare, so a stray name never casts. Read always; written only while the walk is
-- not yet an estimate (as its photo rows).
create policy job_walk_photos_storage_assignee on storage.objects for select to authenticated
  using (bucket_id = 'job-walk-photos' and exists (select 1 from public.job_walk_assignees a
    where a.walk_id::text = split_part(name, '/', 1) and a.user_id = auth.uid()));
create policy job_walk_photos_storage_assignee_write on storage.objects for all to authenticated
  using (bucket_id = 'job-walk-photos' and exists (select 1 from public.job_walk_assignees a join public.job_walks w on w.id = a.walk_id
    where a.walk_id::text = split_part(name, '/', 1) and a.user_id = auth.uid() and w.status <> 'converted'))
  with check (bucket_id = 'job-walk-photos' and exists (select 1 from public.job_walk_assignees a join public.job_walks w on w.id = a.walk_id
    where a.walk_id::text = split_part(name, '/', 1) and a.user_id = auth.uid() and w.status <> 'converted'));

-- The guard (private.guard_walk_assignee_update) is unchanged: only the office and supervisors touch visit_assignee_id.

-- ============================================================================
-- 3. The bell: each person added is told once, never the one who added them (nor a migration, with no user)
-- ============================================================================
drop trigger job_walks_notify_assigned on public.job_walks;
drop function private.notify_walk_assigned();

create function private.notify_walk_assignee_added() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if auth.uid() is null or new.user_id = auth.uid() then return null; end if;
  insert into public.notifications (recipient_id, kind, walk_id) values (new.user_id, 'walk_assigned', new.walk_id);
  return null;
end $$;
revoke execute on function private.notify_walk_assignee_added() from public, anon;
create trigger job_walk_assignees_notify after insert on public.job_walk_assignees
  for each row execute function private.notify_walk_assignee_added();

-- ============================================================================
-- 4. Old writes of visit_assignee_id: the new person joins the list, the old one leaves it
-- ============================================================================
create function private.mirror_walk_assignee() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and old.visit_assignee_id is not null then
    delete from public.job_walk_assignees where walk_id = new.id and user_id = old.visit_assignee_id;
  end if;
  if new.visit_assignee_id is not null then
    insert into public.job_walk_assignees (walk_id, user_id) values (new.id, new.visit_assignee_id) on conflict do nothing;
  end if;
  return null;
end $$;
revoke execute on function private.mirror_walk_assignee() from public, anon;
create trigger job_walks_mirror_assignee after insert on public.job_walks for each row
  when (new.visit_assignee_id is not null) execute function private.mirror_walk_assignee();
create trigger job_walks_mirror_assignee_change after update of visit_assignee_id on public.job_walks for each row
  when (new.visit_assignee_id is distinct from old.visit_assignee_id) execute function private.mirror_walk_assignee();

-- ============================================================================
-- 5. Live: everyone on a walk sees the others' saves (Realtime applies each table's select policy)
-- ============================================================================
alter publication supabase_realtime add table
  public.job_walks, public.job_walk_items, public.job_walk_photos, public.job_walk_assignees;
