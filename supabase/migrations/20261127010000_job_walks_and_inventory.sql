-- Job Walks (Mobile Field Survey -> 1-Click Draft Estimate) + Warehouse/Tech-Van/Site Inventory System.
-- Follows strict Supabase naming conventions (snake_case, plural table names, explicit constraints, RLS on every table)
-- and preserves the Tech Wall (ZERO cost, price, rate, or dollar columns on crew-readable tables).

-- ============================================================================
-- 1. JOB WALKS (Office + Supervisors collect site photos, devices & materials)
-- ============================================================================
create table if not exists public.job_walks (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid null default auth.uid() references public.profiles (id) on delete set null,
  customer_id uuid null references public.customers (id) on delete set null,
  property_id uuid null references public.properties (id) on delete set null,
  customer_name text not null default '',
  site_address text not null default '',
  site_contact text not null default '',
  title text not null default '',
  walk_date date not null default current_date,
  status text not null default 'draft'
    check (status in ('draft', 'ready_to_quote', 'converted')),
  scope_notes text not null default '',
  site_conditions text not null default '',
  lat double precision null check (lat between -90 and 90),
  lng double precision null check (lng between -180 and 180),
  converted_estimate_id uuid null references public.estimates (id) on delete set null
);

create index if not exists job_walks_created_at_idx on public.job_walks (created_at desc);
create index if not exists job_walks_status_idx on public.job_walks (status);

create table if not exists public.job_walk_items (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  walk_id uuid not null references public.job_walks (id) on delete cascade,
  item_id uuid null references public.items (id) on delete set null,
  category text not null default 'device'
    check (category in ('device', 'material', 'pathway', 'cable', 'other')),
  location_label text not null default '',
  description text not null default '',
  manufacturer text not null default '',
  part_number text not null default '',
  unit text not null default 'ea',
  quantity numeric(12, 4) not null default 1 check (quantity >= 0),
  cable_run_ft numeric(10, 2) null check (cable_run_ft is null or cable_run_ft >= 0),
  mount_notes text not null default '',
  est_hours numeric(8, 2) not null default 0 check (est_hours >= 0),
  notes text not null default '',
  sort_order integer not null default 0
);

create index if not exists job_walk_items_walk_id_idx on public.job_walk_items (walk_id);

create table if not exists public.job_walk_photos (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  walk_id uuid not null references public.job_walks (id) on delete cascade,
  walk_item_id uuid null references public.job_walk_items (id) on delete set null,
  storage_path text not null,
  file_name text not null default '',
  location_label text not null default '',
  caption text not null default '',
  taken_by uuid null default auth.uid() references public.profiles (id) on delete set null
);

create index if not exists job_walk_photos_walk_id_idx on public.job_walk_photos (walk_id);

create or replace function private.touch_job_walk_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists job_walks_touch on public.job_walks;
create trigger job_walks_touch
  before update on public.job_walks
  for each row execute function private.touch_job_walk_updated_at();

alter table public.job_walks enable row level security;
alter table public.job_walk_items enable row level security;
alter table public.job_walk_photos enable row level security;

revoke all on public.job_walks, public.job_walk_items, public.job_walk_photos from anon, authenticated;
grant select, insert, update, delete on public.job_walks, public.job_walk_items, public.job_walk_photos to authenticated;

drop policy if exists job_walks_office_supervisor on public.job_walks;
create policy job_walks_office_supervisor on public.job_walks for all to authenticated
  using (private.is_office() or private.is_supervisor())
  with check (private.is_office() or private.is_supervisor());

drop policy if exists job_walk_items_office_supervisor on public.job_walk_items;
create policy job_walk_items_office_supervisor on public.job_walk_items for all to authenticated
  using (private.is_office() or private.is_supervisor())
  with check (private.is_office() or private.is_supervisor());

drop policy if exists job_walk_photos_office_supervisor on public.job_walk_photos;
create policy job_walk_photos_office_supervisor on public.job_walk_photos for all to authenticated
  using (private.is_office() or private.is_supervisor())
  with check (private.is_office() or private.is_supervisor());

-- Storage bucket for Job Walk site photos (private; signed URLs served to authenticated office/supervisors)
insert into storage.buckets (id, name, public)
values ('job-walk-photos', 'job-walk-photos', false)
on conflict (id) do nothing;

drop policy if exists job_walk_photos_storage_all on storage.objects;
create policy job_walk_photos_storage_all on storage.objects for all to authenticated
  using (bucket_id = 'job-walk-photos' and (private.is_office() or private.is_supervisor()))
  with check (bucket_id = 'job-walk-photos' and (private.is_office() or private.is_supervisor()));

-- 1-Click Convert Job Walk -> Draft Estimate (Office only)
create or replace function public.convert_job_walk_to_estimate(p_walk_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_walk public.job_walks%rowtype;
  v_est_id uuid;
  v_ver_id uuid;
  v_cs record;
  v_cat record;
  v_sec_id uuid;
  v_sec_sort int := 0;
  v_line_sort int;
  v_item record;
  v_cat_item record;
  v_desc text;
  v_sec_name text;
  v_sec_kind text;
  v_default_class uuid;
begin
  if not private.is_office() then
    raise exception 'Office access required to convert a job walk into an estimate' using errcode = '42501';
  end if;

  select * into v_walk from public.job_walks where id = p_walk_id;
  if not found then
    raise exception 'Job walk not found' using errcode = 'P0002';
  end if;

  if v_walk.converted_estimate_id is not null then
    return v_walk.converted_estimate_id;
  end if;

  select * into v_cs from public.company_settings limit 1;
  select id into v_default_class from public.labour_classes where is_active order by sort_order, name limit 1;

  insert into public.estimates (title, customer_id, property_id, estimator_id, status)
  values (
    coalesce(nullif(btrim(v_walk.title), ''), 'Job Walk Estimate'),
    v_walk.customer_id,
    v_walk.property_id,
    auth.uid(),
    'draft'
  )
  returning id into v_est_id;

  insert into public.estimate_versions (
    estimate_id, version_no, material_markup_bp, labour_markup_bp, overhead_bp, tax_bp,
    cable_waste_bp, material_waste_bp, labour_difficulty, tax_labour, default_labour_class_id
  )
  values (
    v_est_id, 1,
    coalesce(v_cs.default_material_markup_bp, 4000),
    coalesce(v_cs.default_labour_markup_bp, 0),
    coalesce(v_cs.default_overhead_bp, 0),
    coalesce(v_cs.default_tax_bp, 850),
    coalesce(v_cs.default_cable_waste_bp, 1000),
    coalesce(v_cs.default_material_waste_bp, 0),
    1, false, v_default_class
  )
  returning id into v_ver_id;

  update public.estimates set current_version_id = v_ver_id where id = v_est_id;

  insert into public.estimate_labour_rates (version_id, labour_class_id, rate_cents)
  select v_ver_id, lc.id, lc.default_rate_cents
  from public.labour_classes lc where lc.is_active;

  -- Group walk items cleanly into estimate sections by category
  for v_cat in
    select distinct category from public.job_walk_items where walk_id = p_walk_id
    order by case category when 'device' then 1 when 'pathway' then 2 when 'cable' then 3 when 'material' then 4 else 5 end
  loop
    v_sec_sort := v_sec_sort + 1;
    v_sec_name := case v_cat.category
      when 'device' then 'Devices & Equipment'
      when 'pathway' then 'Pathways'
      when 'cable' then 'Cabling'
      when 'material' then 'Materials'
      else 'Other'
    end;
    v_sec_kind := case v_cat.category when 'device' then 'cameras' else 'other' end;

    insert into public.estimate_sections (version_id, name, sort_order, is_alternate, kind)
    values (v_ver_id, v_sec_name, v_sec_sort, false, v_sec_kind)
    returning id into v_sec_id;

    v_line_sort := 0;
    for v_item in
      select * from public.job_walk_items
      where walk_id = p_walk_id and category = v_cat.category
      order by sort_order, created_at
    loop
      v_line_sort := v_line_sort + 1;
      v_cat_item := null;
      if v_item.item_id is not null then
        select unit_cost_cents, labour_hours_per_unit, labour_class_id, device_type, cable_kind
        into v_cat_item
        from public.items where id = v_item.item_id;
      end if;

      v_desc := trim(concat_ws(' — ',
        nullif(v_item.description, ''),
        nullif(v_item.location_label, ''),
        case when v_item.cable_run_ft is not null and v_item.cable_run_ft > 0 then v_item.cable_run_ft::text || ' ft' else null end,
        nullif(v_item.mount_notes, '')
      ));

      insert into public.estimate_lines (
        version_id, section_id, sort_order, item_id, description, unit, measure, quantity,
        unit_cost_cents, labour_hours_per_unit, labour_class_id, device_type, cable_kind
      )
      values (
        v_ver_id, v_sec_id, v_line_sort, v_item.item_id,
        coalesce(nullif(v_desc, ''), 'Walk Item'),
        coalesce(nullif(v_item.unit, ''), 'ea'),
        'count',
        v_item.quantity,
        coalesce(v_cat_item.unit_cost_cents, 0),
        case when v_item.est_hours > 0 then v_item.est_hours else coalesce(v_cat_item.labour_hours_per_unit, 0) end,
        coalesce(v_cat_item.labour_class_id, v_default_class),
        coalesce(v_cat_item.device_type, 'other'),
        v_cat_item.cable_kind
      );
    end loop;
  end loop;

  -- Pre-populate Proposal Scope with the walk notes
  insert into public.proposals (version_id, scope, inclusions, exclusions, terms)
  values (
    v_ver_id,
    trim(concat_ws(E'\n\n', nullif(v_walk.scope_notes, ''), case when v_walk.site_conditions <> '' then 'Site conditions: ' || v_walk.site_conditions else null end)),
    coalesce(v_cs.default_inclusions, ''),
    coalesce(v_cs.default_exclusions, ''),
    coalesce(v_cs.default_terms, '')
  )
  on conflict (version_id) do nothing;

  update public.job_walks
  set status = 'converted', converted_estimate_id = v_est_id
  where id = p_walk_id;

  return v_est_id;
end;
$$;

revoke all on function public.convert_job_walk_to_estimate(uuid) from public;
grant execute on function public.convert_job_walk_to_estimate(uuid) to authenticated;

-- ============================================================================
-- 2. INVENTORY SYSTEM (Warehouse, Tech Vans & Field/Site — ZERO Cost Columns!)
-- ============================================================================
create table if not exists public.inventory_locations (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  name text not null check (btrim(name) <> ''),
  location_type text not null check (location_type in ('warehouse', 'tech_van', 'site')),
  profile_id uuid null references public.profiles (id) on delete set null,
  job_id uuid null references public.jobs (id) on delete set null,
  notes text not null default '',
  is_active boolean not null default true
);

create index if not exists inventory_locations_type_idx on public.inventory_locations (location_type);
create index if not exists inventory_locations_profile_id_idx on public.inventory_locations (profile_id);
create index if not exists inventory_locations_job_id_idx on public.inventory_locations (job_id);

-- Seed a default Main Warehouse if none exists yet
insert into public.inventory_locations (name, location_type, notes)
select 'Main Warehouse', 'warehouse', 'Primary shop warehouse'
where not exists (select 1 from public.inventory_locations where location_type = 'warehouse');

create table if not exists public.inventory_stock (
  id uuid primary key default gen_random_uuid(),
  updated_at timestamptz not null default now(),
  location_id uuid not null references public.inventory_locations (id) on delete cascade,
  item_id uuid not null references public.items (id) on delete cascade,
  quantity numeric(12, 4) not null default 0 check (quantity >= 0),
  min_quantity numeric(12, 4) not null default 0 check (min_quantity >= 0),
  bin_location text not null default '',
  unique (location_id, item_id)
);

create index if not exists inventory_stock_location_id_idx on public.inventory_stock (location_id);
create index if not exists inventory_stock_item_id_idx on public.inventory_stock (item_id);

create table if not exists public.inventory_transactions (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  transaction_type text not null check (transaction_type in ('receive', 'transfer', 'consume', 'return', 'adjust')),
  from_location_id uuid null references public.inventory_locations (id) on delete set null,
  to_location_id uuid null references public.inventory_locations (id) on delete set null,
  item_id uuid not null references public.items (id) on delete cascade,
  job_id uuid null references public.jobs (id) on delete set null,
  quantity numeric(12, 4) not null check (quantity > 0),
  note text not null default '',
  performed_by uuid null default auth.uid() references public.profiles (id) on delete set null,
  performed_by_name text not null default ''
);

create index if not exists inventory_transactions_created_at_idx on public.inventory_transactions (created_at desc);
create index if not exists inventory_transactions_item_id_idx on public.inventory_transactions (item_id);
create index if not exists inventory_transactions_job_id_idx on public.inventory_transactions (job_id);

alter table public.inventory_locations enable row level security;
alter table public.inventory_stock enable row level security;
alter table public.inventory_transactions enable row level security;

revoke all on public.inventory_locations, public.inventory_stock, public.inventory_transactions from anon, authenticated;
grant select, insert, update, delete on public.inventory_locations, public.inventory_stock, public.inventory_transactions to authenticated;

-- Office: full CRUD on inventory
drop policy if exists inventory_locations_office on public.inventory_locations;
create policy inventory_locations_office on public.inventory_locations for all to authenticated
  using (private.is_office()) with check (private.is_office());

drop policy if exists inventory_stock_office on public.inventory_stock;
create policy inventory_stock_office on public.inventory_stock for all to authenticated
  using (private.is_office()) with check (private.is_office());

drop policy if exists inventory_transactions_office on public.inventory_transactions;
create policy inventory_transactions_office on public.inventory_transactions for all to authenticated
  using (private.is_office()) with check (private.is_office());

-- Crew (Supervisors & Techs): read active warehouses, their own van, or active sites they can see
drop policy if exists inventory_locations_crew_select on public.inventory_locations;
create policy inventory_locations_crew_select on public.inventory_locations for select to authenticated
  using (
    is_active and (
      location_type = 'warehouse'
      or profile_id = auth.uid()
      or private.is_supervisor()
      or (job_id is not null and private.is_on_job(job_id))
    )
  );

drop policy if exists inventory_stock_crew_select on public.inventory_stock;
create policy inventory_stock_crew_select on public.inventory_stock for select to authenticated
  using (exists (select 1 from public.inventory_locations l where l.id = inventory_stock.location_id));

drop policy if exists inventory_transactions_crew_select on public.inventory_transactions;
create policy inventory_transactions_crew_select on public.inventory_transactions for select to authenticated
  using (
    performed_by = auth.uid()
    or private.is_supervisor()
    or (job_id is not null and private.is_on_job(job_id))
  );

-- Crew-safe catalog lookup (zero cost/price columns!) so techs can pick items for inventory without crossing the Tech Wall
create or replace function public.list_crew_catalog_items()
returns table (
  id uuid,
  name text,
  manufacturer text,
  part_number text,
  unit text
)
language sql
stable
security definer
set search_path = ''
as $$
  select i.id, i.name, i.manufacturer, i.part_number, i.unit
  from public.items i
  where i.is_active
  order by i.name, i.part_number
$$;

revoke all on function public.list_crew_catalog_items() from public;
grant execute on function public.list_crew_catalog_items() to authenticated;

-- Atomic inventory transaction RPC (Receive, Transfer, Consume on Job, Return, Adjust)
create or replace function public.record_inventory_transaction(
  p_type text,
  p_item_id uuid,
  p_quantity numeric,
  p_from_location_id uuid default null,
  p_to_location_id uuid default null,
  p_job_id uuid default null,
  p_bin_location text default null,
  p_min_quantity numeric default null,
  p_note text default ''
)
returns public.inventory_transactions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_name text;
  v_cur numeric;
  v_tx public.inventory_transactions%rowtype;
begin
  if v_uid is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  if p_type not in ('receive', 'transfer', 'consume', 'return', 'adjust') then
    raise exception 'Invalid transaction type: %', p_type using errcode = '22023';
  end if;
  if p_quantity is null or p_quantity <= 0 then
    raise exception 'Quantity must be greater than zero' using errcode = '22023';
  end if;
  if p_type in ('receive', 'adjust') and not (private.is_office() or private.is_supervisor()) then
    raise exception 'Office or supervisor access required for %', p_type using errcode = '42501';
  end if;

  select coalesce(full_name, '') into v_name from public.profiles where id = v_uid;

  -- Decrement source location when transferring, returning, or consuming
  if p_from_location_id is not null and p_type in ('transfer', 'consume', 'return') then
    select quantity into v_cur from public.inventory_stock
    where location_id = p_from_location_id and item_id = p_item_id
    for update;

    if coalesce(v_cur, 0) < p_quantity then
      raise exception 'Not enough stock at source location (have %, need %)', coalesce(v_cur, 0), p_quantity using errcode = '23514';
    end if;

    update public.inventory_stock
    set quantity = quantity - p_quantity, updated_at = now()
    where location_id = p_from_location_id and item_id = p_item_id;
  end if;

  -- Increment or set destination location
  if p_to_location_id is not null and p_type in ('receive', 'transfer', 'return', 'adjust') then
    insert into public.inventory_stock (location_id, item_id, quantity, min_quantity, bin_location, updated_at)
    values (
      p_to_location_id,
      p_item_id,
      p_quantity,
      coalesce(p_min_quantity, 0),
      coalesce(p_bin_location, ''),
      now()
    )
    on conflict (location_id, item_id) do update set
      quantity = case when p_type = 'adjust' then excluded.quantity else public.inventory_stock.quantity + excluded.quantity end,
      min_quantity = coalesce(p_min_quantity, public.inventory_stock.min_quantity),
      bin_location = case when p_bin_location is not null and btrim(p_bin_location) <> '' then btrim(p_bin_location) else public.inventory_stock.bin_location end,
      updated_at = now();
  end if;

  insert into public.inventory_transactions (
    transaction_type, from_location_id, to_location_id, item_id, job_id, quantity, note, performed_by, performed_by_name
  )
  values (
    p_type, p_from_location_id, p_to_location_id, p_item_id, p_job_id, p_quantity, coalesce(p_note, ''), v_uid, v_name
  )
  returning * into v_tx;

  return v_tx;
end;
$$;

revoke all on function public.record_inventory_transaction(text, uuid, numeric, uuid, uuid, uuid, text, numeric, text) from public;
grant execute on function public.record_inventory_transaction(text, uuid, numeric, uuid, uuid, uuid, text, numeric, text) to authenticated;
