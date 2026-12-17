-- Device push: each opted-in device stores its Push API subscription (own rows only); a one-row cursor remembers the
-- last notice the scheduled sender has pushed. A tech table: NO price, cost or total column, ever.

create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles on delete cascade,
  -- only the browsers' push services (FCM, Apple, Mozilla, Windows): the sender POSTs to this URL from the server
  endpoint text not null unique check (endpoint ~ '^https://(fcm\.googleapis\.com|([a-z0-9-]+\.)+(push\.apple\.com|push\.services\.mozilla\.com|notify\.windows\.com))/'),
  p256dh text not null check (p256dh <> ''),
  auth text not null check (auth <> ''),
  created_at timestamptz not null default now()
);
create index push_subscriptions_user_idx on public.push_subscriptions (user_id);

alter table public.push_subscriptions enable row level security;
create policy push_subscriptions_select on public.push_subscriptions for select to authenticated using (user_id = auth.uid());
create policy push_subscriptions_insert on public.push_subscriptions for insert to authenticated with check (user_id = auth.uid());
create policy push_subscriptions_delete on public.push_subscriptions for delete to authenticated using (user_id = auth.uid());
revoke all on public.push_subscriptions from anon, authenticated;   -- R10
grant select, insert, delete on public.push_subscriptions to authenticated;
grant select, delete on public.push_subscriptions to service_role;   -- the sender reads them and drops dead ones

-- Same device, new login: the endpoint moves to the new user (a plain insert would hit the unique key, and RLS
-- hides the old owner's row), hence definer.
create function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'sign in first'; end if;
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth)
    values (auth.uid(), p_endpoint, p_p256dh, p_auth)
  on conflict (endpoint) do update set user_id = auth.uid(), p256dh = excluded.p256dh, auth = excluded.auth;
end $$;
revoke execute on function public.save_push_subscription(text, text, text) from public, anon;
grant execute on function public.save_push_subscription(text, text, text) to authenticated;

create table public.push_cursor (
  id boolean primary key default true check (id),
  last_at timestamptz not null
);
insert into public.push_cursor values (default, now());
alter table public.push_cursor enable row level security;   -- no policies: only service_role (bypasses RLS) reaches it
revoke all on public.push_cursor from anon, authenticated;   -- R10
grant select, update on public.push_cursor to service_role;

-- Who the sender may push to, and what each person's RLS lets them see: the sender reads with the service role (no RLS),
-- so for each person not removed (banned) it evaluates, as that person, the bids gate of proposal_signatures_select and
-- roadblocks_select on this batch's roadblocks. Techs never get to_leads notices, so they are not checked.
create function public.push_audience(p_roadblocks uuid[])
returns table (id uuid, role public.user_role, created_at timestamptz, sees_bids boolean, roadblocks uuid[])
language plpgsql security definer set search_path = '' as $$
declare
  old_claims text := current_setting('request.jwt.claims', true);
begin
  for id, role, created_at in
    select p.id, p.role, p.created_at from public.profiles p join auth.users u on u.id = p.id
     where u.banned_until is null or u.banned_until <= now()
  loop
    perform set_config('request.jwt.claims', json_build_object('sub', id, 'role', 'authenticated')::text, true);
    sees_bids := private.sees_bids();
    roadblocks := '{}';
    if role in ('office', 'supervisor') then
      -- roadblocks_select with can_see_job as private.sees_job (jobs_select's copy for definer callers: can_see_job is
      -- security invoker and this function bypasses RLS, so it would see every job), plus the "not trashed" condition
      -- the Trash migration (20261209120000) appends. 92_push_subscriptions pins roadblocks_select and sees_job.
      select coalesce(array_agg(r.id), '{}') into roadblocks from public.roadblocks r
       where r.id = any (p_roadblocks)
         and (private.is_office()
              or (private.sees_job(r.job_id) and (r.kind = 'problem' or r.author_id = auth.uid()))
              or private.leads_job(r.job_id))
         and (r.job_id is null or r.job_id not in (select private.trashed('job')));
    end if;
    return next;
  end loop;
  perform set_config('request.jwt.claims', coalesce(old_claims, ''), true);
end $$;
revoke execute on function public.push_audience(uuid[]) from public, anon, authenticated;
grant execute on function public.push_audience(uuid[]) to service_role;
