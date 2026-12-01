-- Office home dashboard (docs/superpowers/specs/2026-11-30-lve-home-dashboard-design.md): each person's widget layout.
-- One row per person; each entry is "<widget id>:<size>", e.g. 'labor:l'. The app drops entries it doesn't know.
-- No money and no JSON. A person reads and writes only their own row.

create table public.home_layouts (
  user_id uuid primary key default auth.uid() references public.profiles on delete cascade,
  -- at most 30 entries of "<id>:<size>" (or the empty list): a client can't store anything else
  widgets text[] not null check (
    cardinality(widgets) <= 30 and array_to_string(widgets, ',') ~ '^([a-z_]+:[a-z]+(,[a-z_]+:[a-z]+)*)?$'
  ),
  updated_at timestamptz not null default now()
);

alter table public.home_layouts enable row level security;

revoke all on public.home_layouts from anon, authenticated;
grant select, insert, update, delete on public.home_layouts to authenticated;

create policy home_layouts_own on public.home_layouts
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());
