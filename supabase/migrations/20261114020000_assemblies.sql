create table public.assemblies (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  name text not null default '',
  category text not null default '',
  description text not null default '',
  is_active boolean not null default true
);

create table public.assembly_items (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  assembly_id uuid not null references public.assemblies on delete cascade,
  item_id uuid not null references public.items,
  quantity numeric(12,3) not null,
  sort_order float8 not null default 0
);
create index assembly_items_assembly_id_idx on public.assembly_items (assembly_id);

-- office-only: assemblies carry cost through their items (tech pricing rule)
alter table public.assemblies enable row level security;
create policy assemblies_office on public.assemblies for all to authenticated
  using (private.is_office()) with check (private.is_office());
alter table public.assembly_items enable row level security;
create policy assembly_items_office on public.assembly_items for all to authenticated
  using (private.is_office()) with check (private.is_office());

-- R10: drop default grants (incl. TRUNCATE) before granting what is needed
revoke all on public.assemblies, public.assembly_items from anon, authenticated;
grant select, insert, update, delete on public.assemblies, public.assembly_items to authenticated;
