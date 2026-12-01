-- Sites page, catalogue folders, price-age reminders and customer special costs (spec 2026-11-30).
-- Office only throughout: customer_item_costs and site_summaries() give a tech or supervisor nothing.

-- 1. Price age: a company setting, an item override, and when an item's own cost last changed.
alter table public.company_settings
  add column price_check_days int not null default 90 check (price_check_days between 1 and 3650);

alter table public.items
  add column price_check_days int null check (price_check_days between 1 and 3650),
  add column cost_updated_at timestamptz not null default now();

-- A plain before-update trigger (not `update of unit_cost_cents`): items_supplier_to_cost changes the cost when only
-- supplier_id is in the statement, and a column-list trigger would miss that. Fires after it (name order).
create function private.touch_item_cost_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.unit_cost_cents is distinct from old.unit_cost_cents then
    new.cost_updated_at := now();
  end if;
  return new;
end;
$$;

revoke all on function private.touch_item_cost_updated_at() from public, anon;

create trigger items_touch_cost_updated_at
  before update on public.items
  for each row execute function private.touch_item_cost_updated_at();

-- 2. Pricing requests: when LVE opened the vendor email; a new price clears it.
alter table public.item_vendor_prices add column price_requested_at timestamptz null;

create or replace function private.touch_vendor_price_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.unit_cost_cents is distinct from old.unit_cost_cents
     or new.vendor_part_number is distinct from old.vendor_part_number
  then
    new.updated_at := now();
  end if;
  if new.unit_cost_cents is distinct from old.unit_cost_cents then
    new.price_requested_at := null;
  end if;
  return new;
end;
$$;

revoke all on function private.touch_vendor_price_updated_at() from public, anon;

-- 3. Customer special costs: one per customer and item; markup still applies on the estimate.
create table public.customer_item_costs (
  customer_id uuid not null references public.customers (id) on delete cascade,
  item_id uuid not null references public.items (id) on delete cascade,
  unit_cost_cents numeric(12, 4) not null check (unit_cost_cents >= 0),
  -- cascade, not set null: a cost a vendor gave must not become a cost for every vendor
  supplier_id uuid null references public.suppliers (id) on delete cascade,
  note text not null default '',
  expires_on date null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (customer_id, item_id)
);

create index customer_item_costs_item_idx on public.customer_item_costs (item_id);
create index customer_item_costs_supplier_idx on public.customer_item_costs (supplier_id);

alter table public.customer_item_costs enable row level security;

revoke all on public.customer_item_costs from public, anon, authenticated;
grant select, insert, update, delete on public.customer_item_costs to authenticated;

create policy customer_item_costs_office on public.customer_item_costs
  for all to authenticated
  using (private.is_office())
  with check (private.is_office());

create function private.touch_customer_item_cost_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

revoke all on function private.touch_customer_item_cost_updated_at() from public, anon;

create trigger customer_item_costs_touch
  before update on public.customer_item_costs
  for each row execute function private.touch_customer_item_cost_updated_at();

-- 4. A PO line's default cost: the job customer's unexpired special cost (its vendor, or any vendor when it names
-- none), else the PO vendor's price, else the item's cost, never below 0.
create or replace function private.po_line_default_cost()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_cost numeric(12, 4);
begin
  if new.item_id is not null then
    select cic.unit_cost_cents into v_cost
    from public.job_purchase_orders po
    join public.jobs j on j.id = new.job_id
    join public.customer_item_costs cic
      on cic.customer_id = j.customer_id
     and cic.item_id = new.item_id
     and (cic.supplier_id is null or cic.supplier_id = po.supplier_id)
     and (cic.expires_on is null or cic.expires_on >= (now() at time zone 'America/Phoenix')::date)
    where po.id = new.po_id;

    if not found then
      select vp.unit_cost_cents into v_cost
      from public.job_purchase_orders po
      join public.item_vendor_prices vp
        on vp.supplier_id = po.supplier_id
       and vp.item_id = new.item_id
      where po.id = new.po_id;
    end if;

    if not found then
      select i.unit_cost_cents into v_cost
      from public.items i
      where i.id = new.item_id;
    end if;
  end if;

  insert into public.job_purchase_order_item_costs (po_item_id, unit_cost_cents)
  values (new.id, greatest(coalesce(v_cost, 0), 0))
  on conflict do nothing;
  return new;
end;
$$;

revoke all on function private.po_line_default_cost() from public, anon;

-- 5. The Sites page: one row per non-archived site, as one JSON array (one request, past PostgREST's 1,000-row cap).
-- Security definer, office-only: a security-invoker view ran every jobs/time_entries/devices row through those tables'
-- RLS (about 1.2 s per 1,000-row page with 4,000 sites and 100,000 check-ins, recomputed per page); this is ~60 ms for
-- all of them. Pin = average check-in after dropping fixes > 1 km from the median check-in.
create function public.site_summaries()
returns json
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.is_office() then
    return '[]'::json;
  end if;
  return (
    with pts as (
      select j.property_id, te.checkin_lat as lat, te.checkin_lng as lng
      from public.time_entries te
      join public.jobs j on j.id = te.job_id
      where j.property_id is not null and te.checkin_lat is not null and te.checkin_lng is not null
    ), centre as (
      -- the median, not the mean: one fix 5 km out would drag a mean past 1 km from the good ones
      select property_id,
             percentile_cont(0.5) within group (order by lat) as lat,
             percentile_cont(0.5) within group (order by lng) as lng,
             count(*)::int as n
      from pts group by property_id
    ), pin as (
      select p.property_id, avg(p.lat) as lat, avg(p.lng) as lng
      from pts p join centre c using (property_id)
      -- haversine, metres
      where 2 * 6371000 * asin(least(1, sqrt(
              power(sin(radians(p.lat - c.lat) / 2), 2)
              + cos(radians(c.lat)) * cos(radians(p.lat)) * power(sin(radians(p.lng - c.lng) / 2), 2)))) <= 1000
      group by p.property_id
    ), job_stats as (
      select j.property_id,
             count(*) filter (where j.status = 'active')::int as open_jobs,
             max((j.created_at at time zone 'America/Phoenix')::date) as last_job_on
      from public.jobs j where j.property_id is not null group by j.property_id
    ), device_stats as (
      select d.property_id,
             count(*)::int as device_count,
             count(*) filter (where d.warranty_ends >= (now() at time zone 'America/Phoenix')::date)::int as warranty_devices
      from public.devices d where d.status = 'active' group by d.property_id
    )
    select coalesce(json_agg(s order by s.id), '[]'::json)
    from (
      select p.id, p.name, p.street1, p.city, p.province, p.postal_code, p.customer_id,
             coalesce(nullif(c.company_name, ''), c.name) as customer_name,
             coalesce(js.open_jobs, 0) as open_jobs,
             js.last_job_on,
             coalesce(ds.device_count, 0) as device_count,
             coalesce(ds.warranty_devices, 0) as warranty_devices,
             pin.lat as pin_lat,
             pin.lng as pin_lng,
             coalesce(centre.n, 0) as checkins
      from public.properties p
      join public.customers c on c.id = p.customer_id
      left join job_stats js on js.property_id = p.id
      left join device_stats ds on ds.property_id = p.id
      left join pin on pin.property_id = p.id
      left join centre on centre.property_id = p.id
      where not p.is_archived
    ) s
  );
end;
$$;

revoke all on function public.site_summaries() from public, anon;
grant execute on function public.site_summaries() to authenticated;
