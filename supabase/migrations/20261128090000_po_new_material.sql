-- Generate PO lines for material added to a job after initial POs exist (e.g. change orders or hand edits).
-- Office-only, security invoker (runs under the caller's office RLS).

create or replace function public.generate_job_pos_for_new_material(p_job_id uuid)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_job_id uuid;
  v_has_po boolean;
  v_row record;
  v_po_id uuid;
  v_next_sort integer;
  v_added integer := 0;
begin
  if not private.is_office() then
    raise exception 'Office access required' using errcode = '42501';
  end if;

  select id into v_job_id from public.jobs where id = p_job_id for update;
  if not found then
    raise exception 'Job not found' using errcode = 'P0002';
  end if;

  select exists (select 1 from public.job_purchase_orders where job_id = p_job_id) into v_has_po;
  if not v_has_po then
    raise exception 'generate the first POs first';
  end if;

  for v_row in
    -- A catalogue item is matched on the item alone, so a PO line whose description or unit was edited still counts as
    -- ordered; only lines with no item fall back to the text fields.
    with bom as (
      select
        case when jm.item_id is not null then jm.item_id::text
             else concat_ws('|', coalesce(jm.manufacturer, ''), coalesce(jm.part_number, ''), jm.description, jm.unit) end as k,
        jm.item_id,
        min(coalesce(jm.manufacturer, '')) as manufacturer,
        min(coalesce(jm.part_number, '')) as part_number,
        min(jm.description) as description,
        min(jm.unit) as unit,
        sum(jm.quantity) as qty_needed
      from public.job_materials jm
      where jm.job_id = p_job_id
        and jm.quantity > 0
      group by 1, jm.item_id
    ),
    ordered as (
      select
        case when poi.item_id is not null then poi.item_id::text
             else concat_ws('|', coalesce(poi.manufacturer, ''), coalesce(poi.part_number, ''), poi.description, poi.unit) end as k,
        sum(poi.quantity_ordered) as qty_ordered
      from public.job_purchase_order_items poi
      where poi.job_id = p_job_id
      group by 1
    )
    select
      b.item_id,
      b.manufacturer,
      b.part_number,
      b.description,
      b.unit,
      (b.qty_needed - coalesce(o.qty_ordered, 0)) as shortfall,
      i.supplier_id,
      coalesce(nullif(btrim(s.name), ''), 'Unassigned Vendor') as vendor_name
    from bom b
    left join ordered o on o.k = b.k
    left join public.items i on i.id = b.item_id
    left join public.suppliers s on s.id = i.supplier_id
    where (b.qty_needed - coalesce(o.qty_ordered, 0)) > 0
    order by (case when i.supplier_id is null then 1 else 0 end), vendor_name, b.manufacturer, b.part_number, b.description
  loop
    select po.id into v_po_id
    from public.job_purchase_orders po
    where po.job_id = p_job_id
      and po.status = 'waiting_po'
      -- a known supplier is matched on its id (its name may have changed since); no supplier, on the vendor name
      and (case when v_row.supplier_id is not null then po.supplier_id = v_row.supplier_id
                else po.supplier_id is null and po.vendor_name = v_row.vendor_name end)
    order by po.created_at, po.id
    limit 1;

    if v_po_id is null then
      insert into public.job_purchase_orders (job_id, supplier_id, vendor_name, status)
      values (p_job_id, v_row.supplier_id, v_row.vendor_name, 'waiting_po')
      returning id into v_po_id;
    end if;

    select coalesce(max(sort_order), 0) + 1 into v_next_sort
    from public.job_purchase_order_items
    where po_id = v_po_id;

    insert into public.job_purchase_order_items (
      po_id, job_id, item_id, manufacturer, part_number, description, unit, quantity_ordered, sort_order
    )
    values (
      v_po_id, p_job_id, v_row.item_id, v_row.manufacturer, v_row.part_number, v_row.description, v_row.unit, v_row.shortfall, v_next_sort
    );

    v_added := v_added + 1;
  end loop;

  return v_added;
end;
$$;

revoke all on function public.generate_job_pos_for_new_material(uuid) from public, anon;
grant execute on function public.generate_job_pos_for_new_material(uuid) to authenticated;
