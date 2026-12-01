create type public.item_measure as enum ('count', 'length');

create table public.labour_classes (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  name text not null default '' unique,
  cost_rate_cents int not null check (cost_rate_cents >= 0),
  sort_order int not null default 0,
  is_active boolean not null default true
);

create table public.company_settings (
  id boolean primary key default true check (id),
  created_at timestamptz not null default now(),
  company_name text not null default '',
  address text not null default '',
  phone text not null default '',
  email text not null default '',
  default_material_markup_bp int not null default 0,
  default_labour_markup_bp int not null default 0,
  default_overhead_bp int not null default 0,
  default_tax_bp int not null default 0,
  default_cable_waste_bp int not null default 0,
  default_tax_labour boolean not null default false,
  default_labour_class_id uuid null references public.labour_classes,
  default_inclusions text not null default '',
  default_exclusions text not null default '',
  default_terms text not null default ''
);
insert into public.company_settings default values;

create table public.items (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  name text not null default '',
  description text not null default '',
  category text not null default '',
  manufacturer text not null default '',
  part_number text not null default '',
  unit text not null default 'ea',
  measure public.item_measure not null default 'count',
  unit_cost_cents numeric(12,4) not null default 0,
  labour_hours_per_unit numeric(10,4) not null default 0,
  labour_class_id uuid null references public.labour_classes,
  jobber_id text null unique,
  is_active boolean not null default true
);

-- office-only: these tables hold costs, rates and markups (tech pricing rule)
alter table public.labour_classes enable row level security;
create policy labour_classes_office on public.labour_classes for all to authenticated
  using (private.is_office()) with check (private.is_office());
alter table public.company_settings enable row level security;
create policy company_settings_office on public.company_settings for all to authenticated
  using (private.is_office()) with check (private.is_office());
alter table public.items enable row level security;
create policy items_office on public.items for all to authenticated
  using (private.is_office()) with check (private.is_office());

-- R10: drop Supabase's default grants (incl. TRUNCATE, which ignores RLS) so only what follows applies
revoke all on public.labour_classes, public.company_settings, public.items from anon, authenticated;
grant select, insert, update, delete on public.labour_classes, public.company_settings, public.items to authenticated;
