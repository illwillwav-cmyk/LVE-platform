-- Slice 1, hand-offs (docs/superpowers/specs/2026-11-27-lve-slice-1-handoffs-design.md).

-- 1. A visit has its own status. A check-in on the job moves that day's scheduled visits to In progress;
--    Done and Cancelled are set by people.
alter table public.job_schedules
  add column status text not null default 'scheduled'
    check (status in ('scheduled', 'in_progress', 'completed', 'cancelled'));

create or replace function private.visit_started_by_check_in() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- ponytail: the company's days are Arizona days (no daylight saving); a time zone setting would replace this.
  update public.job_schedules s set status = 'in_progress'
  where s.job_id = new.job_id and s.status = 'scheduled'
    and (s.starts_at at time zone 'America/Phoenix')::date = (new.started_at at time zone 'America/Phoenix')::date;
  return new;
end $$;
revoke execute on function private.visit_started_by_check_in() from public, anon;
create trigger time_entries_start_visit after insert on public.time_entries
  for each row execute function private.visit_started_by_check_in();

-- 2. Receiving a purchase order line adds what arrived to the PO's "Receive into" location. Only a rise counts:
--    lowering a received quantity takes nothing back (the office adjusts stock in Inventory). A line with no catalogue
--    item, or a PO with no location, is received on the PO only. quantity_stocked is the most ever put into stock from
--    the line, so lowering then raising again (12 -> 10 -> 12) adds nothing twice.
alter table public.job_purchase_orders
  add column receive_location_id uuid null references public.inventory_locations on delete set null;
-- A new PO receives into the main warehouse (the first warehouse) until the office picks another or "Not into stock".
create or replace function private.po_default_location() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if new.receive_location_id is null then
    select id into new.receive_location_id from public.inventory_locations
      where location_type = 'warehouse' and is_active order by created_at, id limit 1;
  end if;
  return new;
end $$;
revoke execute on function private.po_default_location() from public, anon;
create trigger job_purchase_orders_default_location before insert on public.job_purchase_orders
  for each row execute function private.po_default_location();

alter table public.job_purchase_order_items
  add column quantity_stocked numeric not null default 0 check (quantity_stocked >= 0);

create or replace function private.po_line_received() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare
  v_po public.job_purchase_orders;
begin
  new.quantity_stocked := old.quantity_stocked;   -- set here only, never by a client
  if new.item_id is null or new.quantity_received <= old.quantity_stocked then return new; end if;
  select * into v_po from public.job_purchase_orders where id = new.po_id;
  if v_po.receive_location_id is null then return new; end if;
  perform public.record_inventory_transaction('receive', new.item_id, new.quantity_received - old.quantity_stocked,
    null, v_po.receive_location_id, new.job_id, null, null,
    trim('PO ' || coalesce(nullif(v_po.po_number, ''), v_po.vendor_name)));
  new.quantity_stocked := new.quantity_received;
  return new;
end $$;
revoke execute on function private.po_line_received() from public, anon;
create trigger job_purchase_order_items_received before update on public.job_purchase_order_items
  for each row execute function private.po_line_received();

-- 3. record_inventory_transaction, as before, plus: stock is charged only to a job the caller works on.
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
  -- Stock is charged only to a job the caller works on (this function runs as its owner, so RLS cannot decide it).
  if p_job_id is not null and not (private.is_office() or private.is_on_job(p_job_id) or private.leads_job(p_job_id)) then
    raise exception 'That job is not one of yours' using errcode = '42501';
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

revoke all on function public.record_inventory_transaction(text, uuid, numeric, uuid, uuid, uuid, text, numeric, text) from public, anon;
grant execute on function public.record_inventory_transaction(text, uuid, numeric, uuid, uuid, uuid, text, numeric, text) to authenticated;
