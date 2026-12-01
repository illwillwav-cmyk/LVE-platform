-- Remove access (Settings) bans the login. Supabase then refuses sign-in and refresh, but a token already
-- issued stays valid until it expires (up to an hour), so office rights also end at the ban itself.
create or replace function private.is_office() returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.profiles p join auth.users u on u.id = p.id
                 where p.id = auth.uid() and p.role = 'office' and (u.banned_until is null or u.banned_until <= now()))
$$;
