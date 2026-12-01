-- Purchasing, Vendor POs, Shop Pickup Staging & Site Inventory Fulfillment.
-- Crew-safe by design: ZERO cost, price, rate, or dollar columns live on these tables,
-- so field techs and supervisors can see pickup/site status without crossing the Tech Wall.

create table public.job_purchase_orders (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.jobs (id) on delete cascade,
  supplier_id uuid null references public.suppliers (id) on delete set null,
  vendor_name text not null default '',
  po_number text not null default '',
  status text not null default 'waiting_po'
    check (status in ('waiting_po', 'po_issued', 'ordered', 'received_shop', 'ready_pickup', 'pushed_site', 'picked_up', 'on_site')),
  fulfillment_method text not null default 'pickup'
    check (fulfillment_method in ('pickup', 'site_delivery')),
  staging_location text not null default '',
  tracking_number text not null default '',
  expected_date date null,
  notes text not null default '',
  picked_up_by uuid null references public.profiles (id) on delete set null,
  picked_up_at timestamptz null,
  verified_on_site_by uuid null references public.profiles (id) on delete set null,
  verified_on_site_at timestamptz null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index job_purchase_orders_job_id_idx on public.job_purchase_orders (job_id);
create index job_purchase_orders_status_idx on public.job_purchase_orders (status);

create table public.job_purchase_order_items (
  id uuid primary key default gen_random_uuid(),
  po_id uuid not null references public.job_purchase_orders (id) on delete cascade,
  job_id uuid not null references public.jobs (id) on delete cascade,
  item_id uuid null references public.items (id) on delete set null,
  manufacturer text not null default '',
  part_number text not null default '',
  description text not null default '',
  unit text not null default 'ea',
  quantity_ordered numeric(12, 4) not null default 0 check (quantity_ordered >= 0),
  quantity_received numeric(12, 4) not null default 0 check (quantity_received >= 0),
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

create index job_purchase_order_items_po_id_idx on public.job_purchase_order_items (po_id);
create index job_purchase_order_items_job_id_idx on public.job_purchase_order_items (job_id);

-- Auto-touch updated_at on job_purchase_orders
create or replace function private.touch_job_po_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger job_purchase_orders_touch
  before update on public.job_purchase_orders
  for each row execute function private.touch_job_po_updated_at();

-- Row-Level Security
alter table public.job_purchase_orders enable row level security;
alter table public.job_purchase_order_items enable row level security;

revoke all on public.job_purchase_orders, public.job_purchase_order_items from anon, authenticated;
grant select, insert, update, delete on public.job_purchase_orders, public.job_purchase_order_items to authenticated;

-- Office: full CRUD
create policy job_pos_office on public.job_purchase_orders for all to authenticated
  using (private.is_office()) with check (private.is_office());

create policy job_po_items_office on public.job_purchase_order_items for all to authenticated
  using (private.is_office()) with check (private.is_office());

-- Supervisor: read on active jobs (uses confirm_material_fulfillment RPC for pickup/site confirmation)
create policy job_pos_supervisor_select on public.job_purchase_orders for select to authenticated
  using (private.is_supervisor() and exists (
    select 1 from public.jobs j where j.id = job_purchase_orders.job_id and j.status = 'active'
  ));

create policy job_po_items_supervisor_select on public.job_purchase_order_items for select to authenticated
  using (private.is_supervisor() and exists (
    select 1 from public.jobs j where j.id = job_purchase_order_items.job_id and j.status = 'active'
  ));

-- Tech: read only on active jobs they are assigned to
create policy job_pos_tech_select on public.job_purchase_orders for select to authenticated
  using (private.is_on_job(job_id));

create policy job_po_items_tech_select on public.job_purchase_order_items for select to authenticated
  using (private.is_on_job(job_id));

-- RPC 1: Generate one Vendor PO per vendor from the job's BOM (job_materials + items.supplier_id).
-- Office-only. Idempotent: if POs already exist on the job, returns 0 without duplicating.
create or replace function public.generate_job_pos_from_bom(p_job_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_existing integer;
  v_created integer := 0;
  v_vendor record;
  v_po_id uuid;
begin
  if not private.is_office() then
    raise exception 'Office access required' using errcode = '42501';
  end if;

  if not exists (select 1 from public.jobs where id = p_job_id) then
    raise exception 'Job not found' using errcode = 'P0002';
  end if;

  select count(*) into v_existing from public.job_purchase_orders where job_id = p_job_id;
  if v_existing > 0 then
    return 0;
  end if;

  for v_vendor in
    select
      i.supplier_id,
      coalesce(nullif(btrim(s.name), ''), 'Unassigned Vendor') as vendor_name
    from public.job_materials jm
    left join public.items i on i.id = jm.item_id
    left join public.suppliers s on s.id = i.supplier_id
    where jm.job_id = p_job_id
      and jm.quantity > 0
    group by i.supplier_id, coalesce(nullif(btrim(s.name), ''), 'Unassigned Vendor')
    order by (case when i.supplier_id is null then 1 else 0 end), vendor_name
  loop
    insert into public.job_purchase_orders (job_id, supplier_id, vendor_name, status)
    values (p_job_id, v_vendor.supplier_id, v_vendor.vendor_name, 'waiting_po')
    returning id into v_po_id;

    insert into public.job_purchase_order_items (
      po_id, job_id, item_id, manufacturer, part_number, description, unit, quantity_ordered, sort_order
    )
    select
      v_po_id,
      p_job_id,
      jm.item_id,
      coalesce(jm.manufacturer, ''),
      coalesce(jm.part_number, ''),
      jm.description,
      jm.unit,
      sum(jm.quantity),
      row_number() over (order by coalesce(jm.manufacturer, ''), coalesce(jm.part_number, ''), jm.description)
    from public.job_materials jm
    left join public.items i on i.id = jm.item_id
    left join public.suppliers s on s.id = i.supplier_id
    where jm.job_id = p_job_id
      and jm.quantity > 0
      and i.supplier_id is not distinct from v_vendor.supplier_id
      and coalesce(nullif(btrim(s.name), ''), 'Unassigned Vendor') = v_vendor.vendor_name
    group by jm.item_id, coalesce(jm.manufacturer, ''), coalesce(jm.part_number, ''), jm.description, jm.unit;

    v_created := v_created + 1;
  end loop;

  return v_created;
end;
$$;

revoke all on function public.generate_job_pos_from_bom(uuid) from public;
grant execute on function public.generate_job_pos_from_bom(uuid) to authenticated;

-- RPC 2: Field tech, supervisor, or office confirms material pickup at shop or verification on site.
create or replace function public.confirm_material_fulfillment(p_po_id uuid, p_action text)
returns public.job_purchase_orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_po public.job_purchase_orders;
  v_uid uuid := auth.uid();
begin
  if p_action not in ('picked_up', 'on_site') then
    raise exception 'Invalid action: %', p_action using errcode = '22023';
  end if;

  select * into v_po from public.job_purchase_orders where id = p_po_id;
  if not found then
    raise exception 'Purchase order not found' using errcode = 'P0002';
  end if;

  if not (
    private.is_office()
    or (private.is_supervisor() and exists (select 1 from public.jobs j where j.id = v_po.job_id and j.status = 'active'))
    or private.is_on_job(v_po.job_id)
  ) then
    raise exception 'Not authorized for this job' using errcode = '42501';
  end if;

  if p_action = 'picked_up' then
    update public.job_purchase_orders
      set status = 'picked_up',
          picked_up_by = v_uid,
          picked_up_at = now()
      where id = p_po_id
      returning * into v_po;
  else
    update public.job_purchase_orders
      set status = 'on_site',
          verified_on_site_by = v_uid,
          verified_on_site_at = now()
      where id = p_po_id
      returning * into v_po;
  end if;

  return v_po;
end;
$$;

revoke all on function public.confirm_material_fulfillment(uuid, text) from public;
grant execute on function public.confirm_material_fulfillment(uuid, text) to authenticated;
