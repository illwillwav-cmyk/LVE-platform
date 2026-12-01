create schema private;
grant usage on schema private to authenticated;

create type public.user_role as enum ('office', 'tech');

create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  created_at timestamptz not null default now(),
  full_name text not null default '',
  role public.user_role not null default 'tech'
);

-- security definer so the lookup is not itself filtered by the profiles policies that call it
create function private.is_office() returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'office')
$$;

alter table public.profiles enable row level security;
create policy profiles_select on public.profiles for select to authenticated
  using (id = auth.uid() or private.is_office());
create policy profiles_insert on public.profiles for insert to authenticated
  with check (private.is_office());
create policy profiles_update on public.profiles for update to authenticated
  using (private.is_office()) with check (private.is_office());
create policy profiles_delete on public.profiles for delete to authenticated
  using (private.is_office());

-- R10: drop Supabase's default grants (incl. TRUNCATE, which ignores RLS) so only what follows applies
revoke all on public.profiles from anon, authenticated;
grant select, insert, update, delete on public.profiles to authenticated;
grant all on public.profiles to service_role;

-- lockdown: anon gets nothing in public, now or later
revoke all on all tables in schema public from anon;
alter default privileges in schema public revoke all on tables from anon;
