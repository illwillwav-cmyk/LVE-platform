-- Stage 4: the guide's notices. A version submitted tells the leads; a decision on someone else's version tells its
-- author. Written by a trigger in the same transaction as the move, so a move that is refused leaves no notice.

alter table public.notifications add column guide_id uuid null references public.guides on delete cascade,
  add column guide_revision_id uuid null references public.guide_revisions on delete cascade;

create function private.notify_guide_revision() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if auth.uid() is null or new.status = old.status then return null; end if;
  if new.status = 'submitted' then
    insert into public.notifications (to_leads, kind, guide_id, guide_revision_id)
      values (true, 'guide_submitted', new.guide_id, new.id);
  elsif new.status in ('published', 'sent_back', 'declined') and new.author_id <> auth.uid() then
    insert into public.notifications (recipient_id, kind, detail, guide_id, guide_revision_id)
      values (new.author_id, 'guide_decided', new.status::text, new.guide_id, new.id);
  end if;
  return null;
end $$;
revoke execute on function private.notify_guide_revision() from public, anon;
create trigger guide_revisions_notify after update of status on public.guide_revisions
  for each row execute function private.notify_guide_revision();

-- Task 8's policy, plus: anyone announces their own submitted version to the leads
drop policy notifications_insert on public.notifications;
create policy notifications_insert on public.notifications for insert to authenticated with check (
  actor_id = auth.uid() and (private.is_office() or private.is_supervisor()
    or (to_leads and kind = 'roadblock_raised'
        and exists (select 1 from public.roadblocks r where r.id = roadblock_id and r.author_id = auth.uid()))
    or (to_leads and kind = 'guide_submitted'
        and exists (select 1 from public.guide_revisions g
                    where g.id = guide_revision_id and g.guide_id = notifications.guide_id and g.author_id = auth.uid() and g.status = 'submitted'))));
