-- Purchasing fixes (Dec 19 review):
--  * Generate Vendor POs from BOM ignores POs in the Trash when asking "does this job have POs yet?" (it runs as its
--    owner, so the trash row rules don't hide them).
--  * Deduct (negative) material lines net off before PO quantities are worked out: a part is matched on its item (on its
--    text only when it has none), the same way Generate POs for new material matches, and only a positive net is ordered.
--  * Inventory Adjust may set a count to 0 (an empty bin); every other movement still needs a quantity above 0.

create or replace function public.generate_job_pos_from_bom(p_job_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_created integer := 0;
  v_row record;
  v_po_id uuid;
  v_po_supplier uuid;
  v_po_vendor text;
  v_sort integer;
begin
  if not (private.is_office() and private.can('purchasing.po')) then
    raise exception 'Office access required' using errcode = '42501';
  end if;

  if not exists (select 1 from public.jobs where id = p_job_id) then
    raise exception 'Job not found' using errcode = 'P0002';
  end if;

  if exists (select 1 from public.job_purchase_orders
             where job_id = p_job_id and id not in (select private.trashed('purchase_order'))) then
    return 0;
  end if;

  -- One row per part with a positive net, by vendor; a new PO each time the vendor changes.
  for v_row in
    select * from (
      select
        min(jm.item_id::text)::uuid as item_id,
        min(coalesce(jm.manufacturer, '')) as manufacturer,
        min(coalesce(jm.part_number, '')) as part_number,
        min(jm.description) as description,
        min(jm.unit) as unit,
        sum(jm.quantity) as quantity,
        min(i.supplier_id::text)::uuid as supplier_id,
        min(coalesce(nullif(btrim(s.name), ''), 'Unassigned Vendor')) as vendor_name
      from public.job_materials jm
      left join public.items i on i.id = jm.item_id
      left join public.suppliers s on s.id = i.supplier_id
      where jm.job_id = p_job_id
        and jm.ordered_at is null
      group by case when jm.item_id is not null then jm.item_id::text
                    else concat_ws('|', coalesce(jm.manufacturer, ''), coalesce(jm.part_number, ''), jm.description, jm.unit) end
      having sum(jm.quantity) > 0
    ) n
    order by (case when n.supplier_id is null then 1 else 0 end), n.vendor_name, n.supplier_id, n.manufacturer, n.part_number, n.description
  loop
    if v_po_id is null or v_row.supplier_id is distinct from v_po_supplier or v_row.vendor_name <> v_po_vendor then
      insert into public.job_purchase_orders (job_id, supplier_id, vendor_name, status)
      values (p_job_id, v_row.supplier_id, v_row.vendor_name, 'waiting_po')
      returning id, supplier_id, vendor_name into v_po_id, v_po_supplier, v_po_vendor;
      v_sort := 0;
      v_created := v_created + 1;
    end if;

    v_sort := v_sort + 1;
    insert into public.job_purchase_order_items (
      po_id, job_id, item_id, manufacturer, part_number, description, unit, quantity_ordered, sort_order
    )
    values (v_po_id, p_job_id, v_row.item_id, v_row.manufacturer, v_row.part_number, v_row.description, v_row.unit, v_row.quantity, v_sort);
  end loop;

  return v_created;
end;
$$;

-- The same text patch helper 20261207012000 used: one exact piece of a live function body replaced, then re-created.
create function private.tmp_patch(p_fn regprocedure, p_from text, p_to text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if (length(d) - length(replace(d, p_from, ''))) / length(p_from) <> 1 then
    raise exception '% does not contain exactly one %', p_fn, p_from;
  end if;
  execute replace(d, p_from, p_to);
end $$;

-- New material: the bom CTE sums every unmarked row, deducts included; the shortfall > 0 test already drops a net of 0 or less.
select private.tmp_patch('public.generate_job_pos_for_new_material(uuid)', '
        and jm.quantity > 0
        and jm.ordered_at is null', '
        and jm.ordered_at is null');

select private.tmp_patch('public.record_inventory_transaction(text, uuid, numeric, uuid, uuid, uuid, text, numeric, text, uuid)',
  'if p_quantity is null or p_quantity <= 0 then',
  'if p_quantity is null or p_quantity < 0 or (p_quantity = 0 and p_type <> ''adjust'') then');

drop function private.tmp_patch(regprocedure, text, text);

-- The ledger row of an adjust to 0 records quantity 0.
alter table public.inventory_transactions drop constraint inventory_transactions_quantity_check;
alter table public.inventory_transactions add constraint inventory_transactions_quantity_check
  check (quantity > 0 or (transaction_type = 'adjust' and quantity = 0));
