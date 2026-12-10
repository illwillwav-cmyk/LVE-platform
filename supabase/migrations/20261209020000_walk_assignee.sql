-- Assign job walks to anyone (design 2026-12-09-lve-walk-assignee-and-task-instructions). visit_assignee_id, the booked
-- walk's assignee, is now the walk's "Assigned to", booked or not. Office and supervisor rules are unchanged; a tech
-- (or anyone else) reads and edits only the walks assigned to them, and can't reassign, book, convert, create or delete
-- one. Walks hold no prices: keep it that way (a tech reads every column here).

-- ============================================================================
-- 1. Row-level security for the assignee
-- ============================================================================
create policy job_walks_assignee_select on public.job_walks for select to authenticated
  using (visit_assignee_id = auth.uid());
create policy job_walks_assignee_update on public.job_walks for update to authenticated
  using (visit_assignee_id = auth.uid()) with check (visit_assignee_id = auth.uid());

-- Items and photos: read on my walks; added, changed and removed only while the walk is not yet an estimate.
create policy job_walk_items_assignee_read on public.job_walk_items for select to authenticated
  using (exists (select 1 from public.job_walks w where w.id = walk_id and w.visit_assignee_id = auth.uid()));
create policy job_walk_items_assignee_write on public.job_walk_items for all to authenticated
  using (exists (select 1 from public.job_walks w where w.id = walk_id and w.visit_assignee_id = auth.uid() and w.status <> 'converted'))
  with check (exists (select 1 from public.job_walks w where w.id = walk_id and w.visit_assignee_id = auth.uid() and w.status <> 'converted'));
create policy job_walk_photos_assignee_read on public.job_walk_photos for select to authenticated
  using (exists (select 1 from public.job_walks w where w.id = walk_id and w.visit_assignee_id = auth.uid()));
-- a photo's item is on the same walk
create policy job_walk_photos_assignee_write on public.job_walk_photos for all to authenticated
  using (exists (select 1 from public.job_walks w where w.id = walk_id and w.visit_assignee_id = auth.uid() and w.status <> 'converted'))
  with check (exists (select 1 from public.job_walks w where w.id = walk_id and w.visit_assignee_id = auth.uid() and w.status <> 'converted')
              and (walk_item_id is null or exists (select 1 from public.job_walk_items i where i.id = walk_item_id and i.walk_id = job_walk_photos.walk_id)));

-- A photo row names a file of its own walk (uploads always use <walk id>/…), so deleting it never removes another walk's
-- file. Not valid: checked on every new or changed row, not on the rows already there.
alter table public.job_walk_photos add constraint job_walk_photos_path_in_walk
  check (starts_with(storage_path, walk_id::text || '/')) not valid;

-- Walk photo files live under <walk id>/… (job_walk_photos_original_in_walk); text compare, so a stray name never casts.
create policy job_walk_photos_storage_assignee on storage.objects for all to authenticated
  using (bucket_id = 'job-walk-photos' and exists (select 1 from public.job_walks w
    where w.id::text = split_part(name, '/', 1) and w.visit_assignee_id = auth.uid()))
  with check (bucket_id = 'job-walk-photos' and exists (select 1 from public.job_walks w
    where w.id::text = split_part(name, '/', 1) and w.visit_assignee_id = auth.uid()));

-- ============================================================================
-- 2. What the assignee may change (office and supervisors: anything, as before)
-- ============================================================================
create function private.guard_walk_assignee_update() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  -- a migration or the service role (no user), the office and supervisors: anything, as before
  if auth.uid() is null or private.is_office() or private.is_supervisor() then return new; end if;
  if old.status = 'converted' then
    raise exception 'this walk is already an estimate' using errcode = '42501';
  end if;
  -- the customer and site records too (the office's Convert builds the estimate for them); the typed name, address,
  -- contact and GPS pin stay the assignee's to fill in on site
  if (new.id, new.created_at, new.created_by, new.visit_assignee_id, new.visit_starts_at, new.visit_ends_at, new.converted_estimate_id,
      new.customer_id, new.property_id)
     is distinct from (old.id, old.created_at, old.created_by, old.visit_assignee_id, old.visit_starts_at, old.visit_ends_at, old.converted_estimate_id,
      old.customer_id, old.property_id) then
    raise exception 'the office assigns, books and sets the customer of a walk' using errcode = '42501';
  end if;
  if new.status not in ('draft', 'ready_to_quote') then
    raise exception 'only Walking site or Ready to quote' using errcode = '42501';
  end if;
  return new;
end $$;
revoke execute on function private.guard_walk_assignee_update() from public, anon;
create trigger job_walks_guard_assignee before update on public.job_walks
  for each row execute function private.guard_walk_assignee_update();

-- ============================================================================
-- 3. The bell: "<name> assigned you a job walk"
-- ============================================================================
alter table public.notifications add column walk_id uuid null references public.job_walks on delete cascade;
create index notifications_walk_idx on public.notifications (walk_id) where walk_id is not null;

-- Sent by the office or a supervisor (notifications_insert lets the leads write any notice; nobody else can change the
-- assignee). Never to the person who assigned it.
create function private.notify_walk_assigned() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if auth.uid() is null or new.visit_assignee_id is null or new.visit_assignee_id = auth.uid() then return null; end if;
  if tg_op = 'UPDATE' and new.visit_assignee_id is not distinct from old.visit_assignee_id then return null; end if;
  insert into public.notifications (recipient_id, kind, walk_id) values (new.visit_assignee_id, 'walk_assigned', new.id);
  return null;
end $$;
revoke execute on function private.notify_walk_assigned() from public, anon;
create trigger job_walks_notify_assigned after insert or update of visit_assignee_id on public.job_walks
  for each row execute function private.notify_walk_assigned();
