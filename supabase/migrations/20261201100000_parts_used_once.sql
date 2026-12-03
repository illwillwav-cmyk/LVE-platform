-- Parts used, once: the tech's phone sends a key per submission, and the same key again records nothing more.
-- A double tap or a resend after a lost reply (a dead zone) used to take the stock twice. The Stock tab sends no key
-- and behaves as before. record_inventory_transaction is the 20261128000000 body plus p_request_id.
alter table public.inventory_transactions add column request_id uuid unique;

drop function public.record_inventory_transaction(text, uuid, numeric, uuid, uuid, uuid, text, numeric, text);
create function public.record_inventory_transaction(
  p_type text,
  p_item_id uuid,
  p_quantity numeric,
  p_from_location_id uuid default null,
  p_to_location_id uuid default null,
  p_job_id uuid default null,
  p_bin_location text default null,
  p_min_quantity numeric default null,
  p_note text default '',
  p_request_id uuid default null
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

  -- The same submission again (a double tap, or a resend after the reply was lost): give back what it recorded.
  if p_request_id is not null then
    perform pg_advisory_xact_lock(hashtextextended(p_request_id::text, 0));
    select * into v_tx from public.inventory_transactions where request_id = p_request_id and performed_by = v_uid;
    if found then
      return v_tx;
    end if;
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
    transaction_type, from_location_id, to_location_id, item_id, job_id, quantity, note, performed_by, performed_by_name, request_id
  )
  values (
    p_type, p_from_location_id, p_to_location_id, p_item_id, p_job_id, p_quantity, coalesce(p_note, ''), v_uid, v_name, p_request_id
  )
  returning * into v_tx;

  return v_tx;
end;
$$;

revoke all on function public.record_inventory_transaction(text, uuid, numeric, uuid, uuid, uuid, text, numeric, text, uuid) from public, anon;
grant execute on function public.record_inventory_transaction(text, uuid, numeric, uuid, uuid, uuid, text, numeric, text, uuid) to authenticated;
