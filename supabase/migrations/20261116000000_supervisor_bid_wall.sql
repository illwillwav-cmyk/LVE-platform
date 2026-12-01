-- Smart layer stage 1, Q17: supervisors stop reading bid labour dollars, labour rates and sell totals. These nine
-- tables carry labour rates, labour markup, overhead or sell totals (estimates.value_cents is the selected sell total,
-- labour and tax included), and a row rule cannot hide one column, so the supervisor's read arm goes. The office
-- policies are untouched. estimate_sections, items, assemblies, assembly_items, customers, properties and
-- time_entry_changes keep their arm, so can_see_prices stays.
drop policy job_baseline_select_prices on public.job_baseline;
drop policy labour_classes_select_prices on public.labour_classes;
drop policy estimate_labour_rates_select_prices on public.estimate_labour_rates;
drop policy estimates_select_prices on public.estimates;
drop policy estimate_versions_select_prices on public.estimate_versions;
drop policy estimate_lines_select_prices on public.estimate_lines;
drop policy estimate_line_components_select_prices on public.estimate_line_components;
drop policy proposals_select_prices on public.proposals;
drop policy company_settings_select_prices on public.company_settings;

-- A supervisor adding a guide link still reaches open tasks after losing estimate_lines (link_guide_to_open_tasks).
alter function private.section_holds(uuid, uuid, uuid) security definer;
comment on function private.section_holds(uuid, uuid, uuid) is
  'Security definer: it returns only true or false, so a supervisor''s guide link reaches section tasks without reading estimate lines.';

-- What the field job page and the task hours read: per section only hours and material, with the job's estimate
-- and version numbers. No labour dollars, overhead, sell total or margin. p_job_id null: every active job.
-- The office reads any job by id; a supervisor only an active one; anyone else gets no rows.
-- A job with no baseline rows returns one row with the section columns null.
create function public.job_budget(p_job_id uuid default null)
returns table (job_id uuid, estimate_number int, version_no int, project_title text, section_id uuid, section_name text,
               sort_order float8, is_alternate boolean, labour_hours numeric, material_cost_cents bigint,
               material_sell_cents bigint)
language sql stable security definer set search_path = '' as $$
  select j.id, e.estimate_number, v.version_no, p.title, b.section_id, b.section_name, b.sort_order, b.is_alternate,
         b.labour_hours, b.material_cost_cents, b.material_sell_cents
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

-- The BOM of an estimate's live job, from the job's accepted version: material lines and components only (item,
-- quantity, unit cost), never labour, markup, rate or sell. The office, or a supervisor when the job is active;
-- null for anyone else, and when there is no such job.
create function public.job_bom(p_estimate_id uuid) returns jsonb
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
                       from public.estimate_lines l where l.version_id = v.id), '[]'::jsonb),
    'components', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'line_id', c.line_id, 'item_id', c.item_id,
                                                                'description', c.description, 'unit', c.unit,
                                                                'quantity_per', c.quantity_per,
                                                                'unit_cost_cents', c.unit_cost_cents, 'sort_order', c.sort_order)
                                             order by c.sort_order, c.id)
                            from public.estimate_line_components c join public.estimate_lines l on l.id = c.line_id
                            where l.version_id = v.id), '[]'::jsonb))
  from public.jobs j
  join public.estimates e on e.id = j.estimate_id
  join public.estimate_versions v on v.id = j.baseline_version_id
  where j.estimate_id = p_estimate_id and j.status <> 'cancelled'
    and (private.is_office() or (private.is_supervisor() and j.status = 'active'))
$$;
revoke execute on function public.job_bom(uuid) from public, anon;
grant execute on function public.job_bom(uuid) to authenticated;
