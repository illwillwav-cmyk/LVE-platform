-- The job's next step and Home's "Set up job" rows, computed here instead of reading every material and PO line of
-- every active job into the browser. Office only (anyone else gets no rows); security invoker, so RLS still decides.
-- A material line is covered (not counted) when any of:
--   it is on a PO past Waiting for PO (any quantity: a PO cut because part came from stock still covers it);
--   stock was moved to the job for its item (a consume or transfer charged to the job).
-- Its quantity fully covered by PO + stock is implied by either. Keyed like generate_job_pos_for_new_material.
create function public.job_flow_counts(p_job_id uuid default null)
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
    where jm.quantity > 0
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

revoke all on function public.job_flow_counts(uuid) from public, anon;
grant execute on function public.job_flow_counts(uuid) to authenticated;

-- The setup list's Material and First visit lines get "Not needed for this job" too.
alter table public.jobs drop constraint jobs_setup_hidden_keys,
  add constraint jobs_setup_hidden_keys
  check (setup_hidden <@ array['site_address','site_contact','scope','material','visit','tasks','crew','prints','all']::text[]);
