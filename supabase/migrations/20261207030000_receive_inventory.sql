-- Receive items: many lines into one location in one call (docs/superpowers/specs/2026-12-07-lve-inventory-value-bulk-receive-design.md).
-- Security invoker, so row-level security decides what the caller can see (the location, the items). Every line is the
-- normal single receive (record_inventory_transaction), so the role rule, stock update and movement row are exactly
-- today's; one failing line raises and the whole call is undone. It gives back only the count of lines: never cost.
create function public.receive_inventory(p_location uuid, p_lines jsonb)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_line jsonb;
  v_n int := 0;
  v_item uuid;
  v_qty numeric;
begin
  if auth.uid() is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  -- The single receive's rule and words, checked first so a refused caller learns nothing about locations or items.
  if not ((private.is_office() or private.is_supervisor()) and private.can('purchasing.receive')) then
    raise exception 'Office or supervisor access required for receive' using errcode = '42501';
  end if;
  if p_location is null or not exists (select 1 from public.inventory_locations where id = p_location) then
    raise exception 'Unknown location' using errcode = '22023';
  end if;
  if jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'Nothing to receive' using errcode = '22023';
  end if;
  if jsonb_array_length(p_lines) > 500 then
    raise exception 'At most 500 lines at a time' using errcode = '22023';
  end if;

  for v_line in select value from jsonb_array_elements(p_lines) loop
    v_n := v_n + 1;
    v_item := case when (v_line ->> 'item_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                   then (v_line ->> 'item_id')::uuid end;
    if v_item is null or not exists (select 1 from public.items where id = v_item) then
      raise exception 'Line %: unknown item', v_n using errcode = '22023';
    end if;
    v_qty := case when (v_line ->> 'quantity') ~ '^\s*[0-9]*\.?[0-9]+\s*$' then (v_line ->> 'quantity')::numeric end;
    if v_qty is null or v_qty <= 0 then
      raise exception 'Line %: quantity must be greater than zero', v_n using errcode = '22023';
    end if;
    perform public.record_inventory_transaction(
      'receive', v_item, v_qty, null, p_location, null,
      nullif(btrim(coalesce(v_line ->> 'bin', '')), ''), null, coalesce(v_line ->> 'note', '')
    );
  end loop;
  return v_n;
end;
$$;

revoke all on function public.receive_inventory(uuid, jsonb) from public, anon;
grant execute on function public.receive_inventory(uuid, jsonb) to authenticated;
