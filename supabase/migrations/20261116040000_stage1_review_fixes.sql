-- Smart layer stage 1 review fixes.

-- job_budget no longer returns material sell: material sell carries overhead, so with the material markup (which a
-- supervisor reads) it gives away the overhead %, which is the office's alone (spec section 3). Nothing reads it yet.
drop function public.job_budget(uuid);
create function public.job_budget(p_job_id uuid default null)
returns table (job_id uuid, estimate_number int, version_no int, project_title text, section_id uuid, section_name text,
               sort_order float8, is_alternate boolean, labour_hours numeric, material_cost_cents bigint)
language sql stable security definer set search_path = '' as $$
  select j.id, e.estimate_number, v.version_no, p.title, b.section_id, b.section_name, b.sort_order, b.is_alternate,
         b.labour_hours, b.material_cost_cents - b.labour_material_cost_cents
  from public.jobs j
  join public.estimates e on e.id = j.estimate_id
  join public.estimate_versions v on v.id = j.baseline_version_id
  left join public.estimates p on p.id = j.project_estimate_id
  left join public.job_baseline b on b.job_id = j.id
  where case when p_job_id is null then j.status = 'active' and (private.is_office() or private.is_supervisor())
             else j.id = p_job_id and (private.is_office() or (private.is_supervisor() and j.status = 'active')) end
  order by j.id, b.sort_order, b.section_id nulls last
$$;
revoke execute on function public.job_budget(uuid) from public, anon;
grant execute on function public.job_budget(uuid) to authenticated;

-- job_bom judges Programming/labour the way pricing and the job payload do (lib/estimate-data.ts reads an untyped
-- line or component whose item is Programming/labour as Programming/labour when the bid is loaded): an assembly line
-- is judged by its components alone, so real parts inside an assembly typed Programming/labour stay on the BOM; an
-- item line or a component is out when its own type or its item's current type is Programming/labour. Jobs created before this change keep labour_material_* = 0 unless backfilled.
create or replace function public.job_bom(p_estimate_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'company_name', (select cs.company_name from public.company_settings cs),
    'estimate_number', e.estimate_number,
    'title', e.title,
    'customer', (select jsonb_build_object('name', c.name, 'company_name', c.company_name)
                 from public.customers c where c.id = e.customer_id),
    'accepted_at', e.accepted_at,
    'accepted_alternate_ids', to_jsonb(e.accepted_alternate_ids),
    'version_no', v.version_no,
    'cable_waste_bp', v.cable_waste_bp,
    'material_waste_bp', v.material_waste_bp,
    'sections', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'sort_order', s.sort_order,
                                                              'is_alternate', s.is_alternate) order by s.sort_order, s.id)
                          from public.estimate_sections s where s.version_id = v.id), '[]'::jsonb),
    'lines', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'section_id', l.section_id, 'sort_order', l.sort_order,
                                                           'item_id', l.item_id, 'description', l.description, 'unit', l.unit,
                                                           'measure', l.measure, 'quantity', l.quantity,
                                                           'run_count', l.run_count, 'drop_per_run', l.drop_per_run,
                                                           'waste_bp', l.waste_bp, 'unit_cost_cents', l.unit_cost_cents)
                                        order by l.sort_order, l.id)
                       from public.estimate_lines l left join public.items i on i.id = l.item_id
                       where l.version_id = v.id
                         and (exists (select 1 from public.estimate_line_components c where c.line_id = l.id)
                              or (l.device_type is distinct from 'programming_labour'
                                  and i.device_type is distinct from 'programming_labour'))), '[]'::jsonb),
    'components', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'line_id', c.line_id, 'item_id', c.item_id,
                                                                'description', c.description, 'unit', c.unit,
                                                                'quantity_per', c.quantity_per,
                                                                'unit_cost_cents', c.unit_cost_cents, 'sort_order', c.sort_order)
                                             order by c.sort_order, c.id)
                            from public.estimate_line_components c join public.estimate_lines l on l.id = c.line_id
                            left join public.items i on i.id = c.item_id
                            where l.version_id = v.id
                              and c.device_type is distinct from 'programming_labour'
                              and i.device_type is distinct from 'programming_labour'), '[]'::jsonb))
  from public.jobs j
  join public.estimates e on e.id = j.estimate_id
  join public.estimate_versions v on v.id = j.baseline_version_id
  where j.estimate_id = p_estimate_id and j.status <> 'cancelled'
    and (private.is_office() or (private.is_supervisor() and j.status = 'active'))
$$;

-- Confirming an item's type fills its untyped lines and components by item_id: without these each confirmed item
-- scans both tables.
create index estimate_lines_item_id on public.estimate_lines (item_id);
create index estimate_line_components_item_id on public.estimate_line_components (item_id);

-- One number of a check rule, merged into its params here, so two people editing different numbers of the same rule
-- keep each other's edit. Invoker: RLS, the guard trigger and the history trigger all apply as to a plain update.
create function public.set_check_rule_param(p_id uuid, p_key text, p_value numeric) returns boolean
language sql security invoker set search_path = '' as $$
  with u as (update public.check_rules set params = params || jsonb_build_object(p_key, p_value) where id = p_id returning 1)
  select exists (select 1 from u)
$$;
revoke execute on function public.set_check_rule_param(uuid, text, numeric) from public, anon;
grant execute on function public.set_check_rule_param(uuid, text, numeric) to authenticated;
