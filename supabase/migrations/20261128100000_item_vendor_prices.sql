-- Office-only vendor prices per catalogue item and sync triggers (Slice 9: Purchasing Money).
-- Lean version: no estimate_lines.supplier_id and no estimate copy changes.

create table public.item_vendor_prices (
  item_id uuid not null references public.items (id) on delete cascade,
  supplier_id uuid not null references public.suppliers (id) on delete cascade,
  unit_cost_cents numeric(12, 4) not null check (unit_cost_cents >= 0),
  vendor_part_number text null,
  updated_at timestamptz not null default now(),
  primary key (item_id, supplier_id)
);

create index item_vendor_prices_supplier_idx on public.item_vendor_prices (supplier_id);

alter table public.item_vendor_prices enable row level security;

revoke all on public.item_vendor_prices from anon, authenticated;
grant select, insert, update, delete on public.item_vendor_prices to authenticated;

create policy item_vendor_prices_office on public.item_vendor_prices
  for all to authenticated
  using (private.is_office())
  with check (private.is_office());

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
  return new;
end;
$$;

revoke all on function private.touch_vendor_price_updated_at() from public, anon;

create trigger item_vendor_prices_touch
  before update on public.item_vendor_prices
  for each row execute function private.touch_vendor_price_updated_at();

create or replace function private.vendor_price_to_item()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  update public.items
     set unit_cost_cents = new.unit_cost_cents
   where id = new.item_id
     and supplier_id = new.supplier_id
     and unit_cost_cents is distinct from new.unit_cost_cents;
  return new;
end;
$$;

revoke all on function private.vendor_price_to_item() from public, anon;

create trigger item_vendor_prices_to_item
  after insert or update on public.item_vendor_prices
  for each row execute function private.vendor_price_to_item();

create or replace function private.item_supplier_to_cost()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_cost numeric(12, 4);
begin
  if new.supplier_id is not null and new.supplier_id is distinct from old.supplier_id then
    select vp.unit_cost_cents into v_cost
    from public.item_vendor_prices vp
    where vp.item_id = new.id
      and vp.supplier_id = new.supplier_id;

    if found and new.unit_cost_cents is distinct from v_cost then
      new.unit_cost_cents := v_cost;
    end if;
  end if;
  return new;
end;
$$;

revoke all on function private.item_supplier_to_cost() from public, anon;

create trigger items_supplier_to_cost
  before update of supplier_id on public.items
  for each row execute function private.item_supplier_to_cost();

create or replace function private.item_cost_to_vendor_price()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.supplier_id is not null
     and new.supplier_id is not distinct from old.supplier_id
     and new.unit_cost_cents is distinct from old.unit_cost_cents
     and new.unit_cost_cents >= 0   -- a negative (credit) catalogue cost is not a vendor price
  then
    update public.item_vendor_prices
       set unit_cost_cents = new.unit_cost_cents
     where item_id = new.id
       and supplier_id = new.supplier_id
       and unit_cost_cents is distinct from new.unit_cost_cents;
  end if;
  return new;
end;
$$;

revoke all on function private.item_cost_to_vendor_price() from public, anon;

create trigger items_cost_to_vendor_price
  after update of unit_cost_cents on public.items
  for each row execute function private.item_cost_to_vendor_price();

-- Redefine PO line default cost trigger to prefer the PO vendor's price, else item cost, else 0.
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
    select vp.unit_cost_cents into v_cost
    from public.job_purchase_orders po
    join public.item_vendor_prices vp
      on vp.supplier_id = po.supplier_id
     and vp.item_id = new.item_id
    where po.id = new.po_id;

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
