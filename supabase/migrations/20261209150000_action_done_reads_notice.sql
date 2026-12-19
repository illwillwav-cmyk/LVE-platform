-- Ticking an action item done marks its bell notice read for whoever was told, whoever ticks it, so finished items
-- stop burying roadblocks and signatures. Unticking leaves it read.
create or replace function public.set_action_item_done(p_id text, p_done boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not (private.is_office() or private.is_supervisor() or private.owns_action_item(p_id)) then
    raise exception 'not your action item' using errcode = '42501';
  end if;
  update public.meeting_action_items set status = case when p_done then 'done' else 'open' end,
    done_at = case when p_done then now() end, done_by = case when p_done then auth.uid() end
  where id = p_id;
  if not found then raise exception 'that action item is gone' using errcode = 'P0002'; end if;
  if p_done then
    insert into public.notification_reads (notification_id, user_id)
    select n.id, n.recipient_id from public.notifications n where n.action_item_id = p_id and n.recipient_id is not null
    on conflict do nothing;
  end if;
end $$;
revoke execute on function public.set_action_item_done(text, boolean) from public, anon;
grant execute on function public.set_action_item_done(text, boolean) to authenticated;

-- A change order the customer signed online is approved as 'online' (Signed online). Widens the list; no row changes.
alter table public.estimates drop constraint estimates_co_approval_method_check,
  add constraint estimates_co_approval_method_check check (co_approval_method in ('signed', 'email', 'verbal', 'jobber', 'online'));
