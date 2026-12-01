-- Slice 5: job costing actuals (hours used, material actuals, last check-out).
-- All three are security invoker with search_path = '' (no security-definer function, no views).
-- p_job_ids null = every job the caller can see; callers pass only the jobs they show.

-- Closed time entries only. section_id null = no task, or a task with no section.
-- Security invoker: RLS on time_entries decides what each role sees (office = all, supervisor = jobs they lead, tech = own).
create function public.job_hours_used(p_job_ids uuid[] default null)
returns table (job_id uuid, section_id uuid, hours numeric)
language sql stable security invoker set search_path = '' as $$
  select
    te.job_id,
    t.section_id,
    round(sum(extract(epoch from te.ended_at - te.started_at)) / 3600.0, 4) as hours
  from public.time_entries te
  left join public.tasks t on t.id = te.task_id
  where te.ended_at is not null
    and (p_job_ids is null or te.job_id = any(p_job_ids))
  group by te.job_id, t.section_id
  order by te.job_id, t.section_id nulls last;
$$;
revoke all on function public.job_hours_used(uuid[]) from public, anon;
grant execute on function public.job_hours_used(uuid[]) to authenticated;

-- A job's finish date is its last check-out. Same row-level security as job_hours_used; jobs with none are left out.
create function public.job_last_checkout(p_job_ids uuid[] default null)
returns table (job_id uuid, last_checkout timestamptz)
language sql stable security invoker set search_path = '' as $$
  select te.job_id, max(te.ended_at)
  from public.time_entries te
  where te.ended_at is not null
    and (p_job_ids is null or te.job_id = any(p_job_ids))
  group by te.job_id
  order by te.job_id;
$$;
revoke all on function public.job_last_checkout(uuid[]) from public, anon;
grant execute on function public.job_last_checkout(uuid[]) to authenticated;

-- Office-only material actuals following the shared material cost rule (Slices 5 & 9):
-- 1. Stock consumed on the job adds cost, a return on the job takes it back, both at the job's own PO cost for the item:
--    the average over ALL its PO lines for that item weighted by quantity received (stocked or not), so a return of
--    direct-to-site material takes back what its receipt added. A PO line cost of 0 means unknown and is left out.
--    No PO cost: the catalogue cost, clamped >= 0 (credit items).
-- 2. Received PO quantity that never went into stock (greatest(quantity_received - quantity_stocked, 0)) counts on
--    receipt at the line's cost (0 = unknown), else catalogue cost clamped >= 0.
-- 3. receive, transfer and adjust add nothing. A job's total is never below 0 (an over-return).
-- uncosted_lines counts each uncosted item once per job (a PO line with no item counts as its own line).
create function public.job_material_actuals(p_job_ids uuid[] default null)
returns table (job_id uuid, material_cost_cents bigint, uncosted_lines int)
language plpgsql stable security invoker set search_path = '' as $$
begin
  if not private.is_office() then
    raise exception 'Office only' using errcode = '42501';
  end if;

  return query
  with po_item_avg as (
    select
      poi.job_id,
      poi.item_id,
      sum(poi.quantity_received * c.unit_cost_cents) / sum(poi.quantity_received) as unit_cost_cents
    from public.job_purchase_order_items poi
    join public.job_purchase_order_item_costs c on c.po_item_id = poi.id
    where poi.item_id is not null
      and poi.quantity_received > 0
      and c.unit_cost_cents > 0
      and (p_job_ids is null or poi.job_id = any(p_job_ids))
    group by poi.job_id, poi.item_id
  ),
  stock_lines as (
    select
      it.job_id,
      'item:' || it.item_id::text as uncosted_key,
      (case when it.transaction_type = 'consume' then 1 else -1 end)
        * it.quantity * coalesce(pa.unit_cost_cents, greatest(i.unit_cost_cents, 0), 0) as signed_cost,
      coalesce(pa.unit_cost_cents, greatest(i.unit_cost_cents, 0), 0) <= 0 as is_uncosted
    from public.inventory_transactions it
    left join po_item_avg pa on pa.job_id = it.job_id and pa.item_id = it.item_id
    left join public.items i on i.id = it.item_id
    where it.job_id is not null
      and it.transaction_type in ('consume', 'return')
      and (p_job_ids is null or it.job_id = any(p_job_ids))
  ),
  direct_po_lines as (
    select
      poi.job_id,
      coalesce('item:' || poi.item_id::text, 'line:' || poi.id::text) as uncosted_key,
      greatest(poi.quantity_received - poi.quantity_stocked, 0)
        * coalesce(nullif(c.unit_cost_cents, 0), greatest(i.unit_cost_cents, 0), 0) as signed_cost,
      coalesce(nullif(c.unit_cost_cents, 0), greatest(i.unit_cost_cents, 0), 0) <= 0 as is_uncosted
    from public.job_purchase_order_items poi
    left join public.job_purchase_order_item_costs c on c.po_item_id = poi.id
    left join public.items i on i.id = poi.item_id
    where greatest(poi.quantity_received - poi.quantity_stocked, 0) > 0
      and (p_job_ids is null or poi.job_id = any(p_job_ids))
  ),
  all_lines as (
    select s.job_id, s.uncosted_key, s.signed_cost, s.is_uncosted from stock_lines s
    union all
    select d.job_id, d.uncosted_key, d.signed_cost, d.is_uncosted from direct_po_lines d
  )
  select
    a.job_id,
    greatest(round(sum(a.signed_cost)), 0)::bigint as material_cost_cents,
    (count(distinct a.uncosted_key) filter (where a.is_uncosted))::int as uncosted_lines
  from all_lines a
  group by a.job_id
  order by a.job_id;
end;
$$;
revoke all on function public.job_material_actuals(uuid[]) from public, anon;
grant execute on function public.job_material_actuals(uuid[]) to authenticated;
