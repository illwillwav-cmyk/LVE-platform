-- Mark ordered (BOM lines bought without a PO in LVE) and PO sent (a PO issued from QuickBooks, with how it's coming).
-- Additive: new nullable/defaulted columns, three office-only definer RPCs, and the three readers of "not ordered yet"
-- (job_flow_counts and both PO generators) skip lines marked ordered, so a marked line is never ordered twice.

alter table public.job_materials
  add column ordered_at timestamptz,
  add column ordered_by uuid references public.profiles(id) on delete set null,
  add column ordered_by_name text not null default '',
  add column ordered_note text not null default '';

alter table public.job_purchase_orders
  add column sent_on date,               -- a plain date: a date cast to timestamptz shows a day early in Arizona
  add column sent_by_name text not null default '',
  add column sent_how text check (sent_how in ('shipping', 'pickup')),  -- not fulfillment_method (shop staging vs site drop)
  add column carrier text not null default '',
  add column pickup_location text not null default '',
  add column pickup_ready_at timestamptz,
  add column pickup_ref text not null default '';

-- job_materials keeps its select/insert grants only: the ordered columns are written by these RPCs alone.
create function public.mark_materials_ordered(p_ids uuid[], p_note text default '')
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_n integer;
  v_name text;
begin
  if not private.is_office() then
    raise exception 'Office access required' using errcode = '42501';
  end if;
  if coalesce(cardinality(p_ids), 0) = 0 then return 0; end if;
  if (select count(*) from public.job_materials where id = any(p_ids)) <> (select count(distinct x) from unnest(p_ids) x) then
    raise exception 'Material line not found' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.job_materials jm join public.jobs j on j.id = jm.job_id
             where jm.id = any(p_ids) and j.status = 'cancelled') then
    raise exception 'This job is cancelled' using errcode = 'P0001';
  end if;
  select coalesce(full_name, '') into v_name from public.profiles where id = auth.uid();
  update public.job_materials
     set ordered_at = now(), ordered_by = auth.uid(), ordered_by_name = coalesce(v_name, ''),
         ordered_note = btrim(coalesce(p_note, ''))
   where id = any(p_ids) and ordered_at is null;
  get diagnostics v_n = row_count;
  return v_n;
end $$;

create function public.unmark_materials_ordered(p_ids uuid[])
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_n integer;
begin
  if not private.is_office() then
    raise exception 'Office access required' using errcode = '42501';
  end if;
  if exists (select 1 from public.job_materials jm join public.jobs j on j.id = jm.job_id
             where jm.id = any(p_ids) and j.status = 'cancelled') then
    raise exception 'This job is cancelled' using errcode = 'P0001';
  end if;
  update public.job_materials
     set ordered_at = null, ordered_by = null, ordered_by_name = '', ordered_note = ''
   where id = any(p_ids) and ordered_at is not null;
  get diagnostics v_n = row_count;
  return v_n;
end $$;

-- Records a PO sent from QuickBooks. Moves Waiting for PO to PO Issued only: editing a PO that already arrived or was
-- picked up never moves it back. Shipping clears the pickup fields and Pickup clears carrier/tracking.
create function public.mark_po_sent(p_po_id uuid, p_po_number text, p_sent_on date, p_how text, p_carrier text,
  p_tracking text, p_expected date, p_pickup_location text, p_pickup_ready_at timestamptz, p_pickup_ref text, p_notes text)
returns public.job_purchase_orders
language plpgsql security definer set search_path = '' as $$
declare
  v_po public.job_purchase_orders;
  v_name text;
  v_ship boolean := p_how = 'shipping';
begin
  if not private.is_office() then
    raise exception 'Office access required' using errcode = '42501';
  end if;
  if nullif(btrim(coalesce(p_po_number, '')), '') is null then
    raise exception 'Enter the QuickBooks PO number' using errcode = '22023';
  end if;
  if p_how is null or p_how not in ('shipping', 'pickup') then
    raise exception 'How it''s coming must be shipping or pickup' using errcode = '22023';
  end if;
  if exists (select 1 from public.job_purchase_orders po join public.jobs j on j.id = po.job_id
             where po.id = p_po_id and j.status = 'cancelled') then
    raise exception 'This job is cancelled' using errcode = 'P0001';
  end if;
  select coalesce(full_name, '') into v_name from public.profiles where id = auth.uid();
  update public.job_purchase_orders set
    po_number = btrim(p_po_number),
    sent_on = coalesce(p_sent_on, current_date),
    sent_how = p_how,
    sent_by_name = coalesce(v_name, ''),
    carrier = case when v_ship then btrim(coalesce(p_carrier, '')) else '' end,
    tracking_number = case when v_ship then btrim(coalesce(p_tracking, '')) else '' end,
    expected_date = p_expected,
    pickup_location = case when v_ship then '' else btrim(coalesce(p_pickup_location, '')) end,
    pickup_ready_at = case when v_ship then null else p_pickup_ready_at end,
    pickup_ref = case when v_ship then '' else btrim(coalesce(p_pickup_ref, '')) end,
    notes = btrim(coalesce(p_notes, '')),
    status = case when status = 'waiting_po' then 'po_issued' else status end
  where id = p_po_id
  returning * into v_po;
  if v_po.id is null then
    raise exception 'Purchase order not found' using errcode = 'P0002';
  end if;
  return v_po;
end $$;

revoke all on function public.mark_materials_ordered(uuid[], text) from public, anon;
revoke all on function public.unmark_materials_ordered(uuid[]) from public, anon;
revoke all on function public.mark_po_sent(uuid, text, date, text, text, text, date, text, timestamptz, text, text) from public, anon;
grant execute on function public.mark_materials_ordered(uuid[], text) to authenticated;
grant execute on function public.unmark_materials_ordered(uuid[]) to authenticated;
grant execute on function public.mark_po_sent(uuid, text, date, text, text, text, date, text, timestamptz, text, text) to authenticated;

-- The three readers of "not ordered yet" skip lines marked ordered. Bodies copied from 20261201130000, 20261127000000
-- and 20261128090000 with only that filter added; create or replace keeps their grants.

create or replace function public.job_flow_counts(p_job_id uuid default null)
returns table (job_id uuid, unordered_count integer, has_visit boolean, has_checkin boolean)
language sql stable security invoker set search_path = '' as $$
  with j as (
    select id from public.jobs
    where status = 'active' and private.is_office() and (p_job_id is null or id = p_job_id)
  ),
  need as materialized (
    select jm.job_id, jm.item_id,
      case when jm.item_id is not null then jm.item_id::text
           else concat_ws('|', jm.manufacturer, jm.part_number, jm.description, jm.unit) end as k
    from public.job_materials jm join j on j.id = jm.job_id
    where jm.quantity > 0 and jm.ordered_at is null
    group by 1, 2, 3
  ),
  on_po as materialized (
    select distinct poi.job_id,
      case when poi.item_id is not null then poi.item_id::text
           else concat_ws('|', poi.manufacturer, poi.part_number, poi.description, poi.unit) end as k
    from public.job_purchase_order_items poi
    join public.job_purchase_orders po on po.id = poi.po_id
    join j on j.id = poi.job_id
    where po.status <> 'waiting_po'
  ),
  from_stock as materialized (
    select distinct t.job_id, t.item_id
    from public.inventory_transactions t join j on j.id = t.job_id
    where t.transaction_type in ('consume', 'transfer')
  ),
  u as materialized (   -- once, not once per job: the planner can't tell how many jobs j holds
    select n.job_id, count(*)::int as n
    from need n
    left join on_po p on p.job_id = n.job_id and p.k = n.k
    left join from_stock s on s.job_id = n.job_id and s.item_id = n.item_id
    where p.job_id is null and s.job_id is null
    group by n.job_id
  )
  select j.id, coalesce(u.n, 0),
    exists (select 1 from public.job_schedules v where v.job_id = j.id and v.status <> 'cancelled'),
    exists (select 1 from public.time_entries te where te.job_id = j.id)
  from j
  left join u on u.job_id = j.id
$$;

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
      and jm.ordered_at is null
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
      and jm.ordered_at is null
      and i.supplier_id is not distinct from v_vendor.supplier_id
      and coalesce(nullif(btrim(s.name), ''), 'Unassigned Vendor') = v_vendor.vendor_name
    group by jm.item_id, coalesce(jm.manufacturer, ''), coalesce(jm.part_number, ''), jm.description, jm.unit;

    v_created := v_created + 1;
  end loop;

  return v_created;
end;
$$;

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
        and jm.ordered_at is null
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
