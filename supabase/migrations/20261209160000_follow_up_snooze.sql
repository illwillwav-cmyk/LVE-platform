-- Home's Follow up row: "Followed up" hides it until a day (3, 7 or 14 days on) with a one-line note, and "Lost"
-- marks the bid Declined (estimates.status, as before) with a short reason kept here. A side table, so the estimate
-- row (copied, revised and typed in full in many places) is unchanged. Office only, like estimates.
-- Material's "Not needed" already lives in jobs.setup_hidden.
create table public.estimate_follow_ups (
  estimate_id uuid primary key references public.estimates on delete cascade,
  follow_up_on date null,   -- no Follow up row on Home before this day
  note text not null default '' check (char_length(note) <= 200),
  lost_reason text not null default '' check (char_length(lost_reason) <= 200),
  updated_at timestamptz not null default now(),
  updated_by uuid null default auth.uid() references public.profiles on delete set null
);
alter table public.estimate_follow_ups enable row level security;
create policy estimate_follow_ups_select on public.estimate_follow_ups for select to authenticated using ((select private.is_office()));
create policy estimate_follow_ups_insert on public.estimate_follow_ups for insert to authenticated with check ((select private.is_office()));
create policy estimate_follow_ups_update on public.estimate_follow_ups for update to authenticated
  using ((select private.is_office())) with check ((select private.is_office()));
create policy estimate_follow_ups_delete on public.estimate_follow_ups for delete to authenticated using ((select private.is_office()));
revoke all on public.estimate_follow_ups from public, anon, authenticated;
grant select, insert, update, delete on public.estimate_follow_ups to authenticated;
