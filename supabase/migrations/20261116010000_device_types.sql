-- Smart layer stage 1: device type, cable kind, capacity and section fields. Fixed enums, like item_measure.
-- A line or component copies its item's device type and cable kind when it is added (null included: untyped,
-- read as Other); copy_version and create_job carry them. Programming/labour dollars priced as material are counted
-- apart in job_baseline, so nothing a supervisor reads includes them.
create type public.device_type as enum ('camera','card_reader','electric_strike','maglock','lock_power_supply','rex',
  'door_contact','access_controller','fire_alarm_interface','wap','data_drop','cable','poe_switch','poe_injector',
  'camera_power_supply','nvr','nvr_licence','hard_drive','patch_panel','ups','cable_support','conduit','firestop',
  'display','mount','intrusion_panel','keypad','motion_pir','glass_break','siren','intercom','gate_operator','speaker',
  'amplifier','media_converter','enclosure','programming_labour','other');
create type public.cable_kind as enum ('cat_copper','fiber','composite_reader','coax','speaker','other');
create type public.section_kind as enum ('cameras','access_control','data_wap','intrusion_av_intercom','head_end','other');

alter table public.items
  add column device_type public.device_type null,
  add column device_type_confirmed boolean not null default false,
  add column cable_kind public.cable_kind null,
  add column ports int null check (ports >= 0),
  add column poe_watts numeric(8,2) null check (poe_watts >= 0),
  add column poe_draw_w numeric(8,2) null check (poe_draw_w >= 0),
  add column channels int null check (channels >= 0),
  add column outputs int null check (outputs >= 0),
  add column amps numeric(8,3) null check (amps >= 0),
  add column doors int null check (doors >= 0),
  add column includes_storage boolean null,
  add column self_powered boolean null;
alter table public.assemblies add column device_type public.device_type null;
alter table public.estimate_lines add column device_type public.device_type null, add column cable_kind public.cable_kind null;
alter table public.estimate_line_components add column device_type public.device_type null, add column cable_kind public.cable_kind null;
alter table public.job_materials add column device_type public.device_type null, add column cable_kind public.cable_kind null;
alter table public.estimate_sections
  add column kind public.section_kind null,   -- null = automatic
  add column uses_existing_cabling boolean not null default false,
  add column door_hardware_by_others boolean not null default false;
alter table public.job_baseline
  add column labour_material_cost_cents bigint not null default 0,
  add column labour_material_sell_cents bigint not null default 0;

-- Owner answer 4: Programming/labour prices are office only; null stays visible until confirmed.
-- can_see_prices, not is_supervisor, so 01_roles' office-only guard matches it; the office reads every row through items_office.
drop policy items_select_prices on public.items;
create policy items_select_supervisor on public.items for select to authenticated
  using (private.can_see_prices() and device_type is distinct from 'programming_labour');

-- Confirming an item's type fills the untyped lines and components of that item. Security invoker: RLS
-- (version_editable) skips locked versions, so accepted history is never rewritten.
create function private.fill_confirmed_device_type() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  update public.estimate_lines set device_type = new.device_type, cable_kind = new.cable_kind
    where item_id = new.id and device_type is null;
  update public.estimate_line_components set device_type = new.device_type, cable_kind = new.cable_kind
    where item_id = new.id and device_type is null;
  return new;
end $$;
revoke execute on function private.fill_confirmed_device_type() from public, anon;
create trigger items_fill_confirmed_device_type after update of device_type_confirmed on public.items
  for each row when (not old.device_type_confirmed and new.device_type_confirmed)
  execute function private.fill_confirmed_device_type();

-- Same as 20261115230000_takeoff_marks.sql, plus the new section, line and component columns.
create or replace function private.copy_version(p_src_version_id uuid, p_dst_estimate_id uuid, p_version_no int) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  v_new uuid;
  v_same_estimate boolean;
  v_sections jsonb;   -- old section id -> new section id
  v_lines jsonb;      -- old line id -> new line id
begin
  if not private.is_office() then raise exception 'office only' using errcode = '42501'; end if;
  select estimate_id = p_dst_estimate_id into v_same_estimate from public.estimate_versions where id = p_src_version_id;
  if not found then raise exception 'version not found'; end if;

  insert into public.estimate_versions (estimate_id, version_no, material_markup_bp, labour_markup_bp, overhead_bp,
                                        tax_bp, cable_waste_bp, material_waste_bp, labour_difficulty, tax_labour,
                                        default_labour_class_id)
    select p_dst_estimate_id, p_version_no, material_markup_bp, labour_markup_bp, overhead_bp,
           tax_bp, cable_waste_bp, material_waste_bp, labour_difficulty, tax_labour, default_labour_class_id
    from public.estimate_versions where id = p_src_version_id
  returning id into v_new;

  insert into public.estimate_labour_rates (version_id, labour_class_id, cost_rate_cents)
    select v_new, labour_class_id, cost_rate_cents from public.estimate_labour_rates where version_id = p_src_version_id;

  select jsonb_object_agg(id, gen_random_uuid()) into v_sections
    from public.estimate_sections where version_id = p_src_version_id;
  insert into public.estimate_sections (id, version_id, name, sort_order, is_alternate, kind, uses_existing_cabling,
                                        door_hardware_by_others)
    select (v_sections->>id::text)::uuid, v_new, name, sort_order, is_alternate, kind, uses_existing_cabling,
           door_hardware_by_others
    from public.estimate_sections where version_id = p_src_version_id;

  select jsonb_object_agg(id, gen_random_uuid()) into v_lines
    from public.estimate_lines where version_id = p_src_version_id;
  insert into public.estimate_lines (id, version_id, section_id, sort_order, item_id, assembly_id, takeoff_item_id,
                                     description, unit, measure, quantity, run_count, drop_per_run, waste_bp,
                                     unit_cost_cents, labour_hours_per_unit, labour_class_id, labour_rate_cents,
                                     material_markup_bp, labour_markup_bp, labour_difficulty, takeoff_style,
                                     device_type, cable_kind)
    select (v_lines->>id::text)::uuid, v_new, (v_sections->>section_id::text)::uuid, sort_order, item_id, assembly_id,
           -- a takeoff item belongs to its own estimate's drawings, so only a revision keeps the link
           case when v_same_estimate then takeoff_item_id end,
           description, unit, measure, quantity, run_count, drop_per_run, waste_bp,
           unit_cost_cents, labour_hours_per_unit, labour_class_id, labour_rate_cents,
           material_markup_bp, labour_markup_bp, labour_difficulty, takeoff_style,
           device_type, cable_kind
    from public.estimate_lines where version_id = p_src_version_id;

  insert into public.estimate_line_components (line_id, item_id, description, unit, quantity_per, unit_cost_cents,
                                               labour_hours_per_unit, labour_class_id, sort_order, device_type, cable_kind)
    select (v_lines->>c.line_id::text)::uuid, c.item_id, c.description, c.unit, c.quantity_per, c.unit_cost_cents,
           c.labour_hours_per_unit, c.labour_class_id, c.sort_order, c.device_type, c.cable_kind
    from public.estimate_line_components c join public.estimate_lines l on l.id = c.line_id
    where l.version_id = p_src_version_id;

  -- the drawings belong to this estimate, so only a revision carries the takeoff; states first, so every run has its scale
  if v_same_estimate then
    insert into public.takeoff_sheet_states (version_id, sheet_id, ft_per_pt, is_done)
      select v_new, sheet_id, ft_per_pt, is_done from public.takeoff_sheet_states where version_id = p_src_version_id;
    insert into public.takeoff_marks (version_id, line_id, sheet_id, points)
      select v_new, (v_lines->>line_id::text)::uuid, sheet_id, points from public.takeoff_marks where version_id = p_src_version_id;
  end if;

  return v_new;
end $$;

-- Same as 20261115180000_phase_jobs.sql, plus: the baseline's labour-as-material columns (0 when a caller leaves them
-- out), and each material's device type and cable kind. A Programming/labour material row is never written, whatever
-- the caller sends, so no labour dollar reaches job_materials.
create or replace function public.create_job(p_estimate_id uuid, p_baseline jsonb, p_materials jsonb, p_job_number int default null)
returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  v_est public.estimates;
  v_job uuid;
  v_number int;
  v_constraint text;
  v_project uuid;
  v_existing int;
begin
  if not private.is_office() then raise exception 'office only' using errcode = '42501'; end if;
  v_project := private.lock_project_of(p_estimate_id);
  select * into v_est from public.estimates where id = p_estimate_id for update;
  if not found or v_est.is_template then raise exception 'estimate not found'; end if;
  if v_est.status <> 'accepted' then raise exception 'estimate is not accepted'; end if;

  -- jobs_guard keeps a live job on the version it was accepted on, so this is always the right one
  select id into v_job from public.jobs where estimate_id = p_estimate_id and status <> 'cancelled';
  if found then return v_job; end if;

  -- a project keeps its number even when every phase job is cancelled
  if v_project is not null then
    select job_number into v_existing from public.jobs where project_estimate_id = v_project limit 1;
  end if;
  if v_existing is not null then
    if p_job_number is not null and p_job_number <> v_existing then
      raise exception 'this project already has a job number';
    end if;
    v_number := v_existing;
  else
    v_number := coalesce(p_job_number, public.next_job_number());
  end if;
  if not (v_number between 1 and 999999) then
    raise exception 'job number must be a whole number from 1 to 999999';
  end if;
  if exists (
    with b as (select section_id from jsonb_to_recordset(p_baseline) as x(section_id uuid)),
         a as (select id from public.estimate_sections where version_id = v_est.current_version_id and not is_alternate
               union select unnest(v_est.accepted_alternate_ids))
    (select section_id from b except select id from a) union all (select id from a except select section_id from b)
  ) then
    raise exception 'baseline does not match the accepted sections';
  end if;
  if (select coalesce(sum(sell_cents), 0) from jsonb_to_recordset(p_baseline) as x(sell_cents bigint)) <> v_est.value_cents then
    raise exception 'baseline does not match the accepted value';
  end if;
  if exists (select 1 from jsonb_to_recordset(p_materials) as m(section_id uuid)
             where not exists (select 1 from jsonb_to_recordset(p_baseline) as x(section_id uuid)
                               where x.section_id = m.section_id)) then
    raise exception 'material outside the accepted sections';
  end if;

  -- No "is the number free" check first: two callers can both pass one. The exclusion constraints are the only judge.
  begin
    insert into public.jobs (job_number, estimate_id, baseline_version_id, title, customer_id, property_id,
                             customer_name, site_address, pm_id)
      select v_number, v_est.id, v_est.current_version_id, v_est.title, v_est.customer_id, v_est.property_id,
             coalesce(nullif(c.company_name, ''), c.name),
             coalesce((select concat_ws(', ', nullif(street1, ''), nullif(street2, ''), nullif(city, ''),
                                        nullif(province, ''), nullif(postal_code, ''))
                       from public.properties where id = v_est.property_id), ''),
             v_est.estimator_id
      from public.customers c where c.id = v_est.customer_id
    returning id into v_job;
  exception when unique_violation or exclusion_violation then
    get stacked diagnostics v_constraint = constraint_name;
    if v_constraint = 'jobs_job_number_owner' then raise exception 'job number is already in use'; end if;
    if v_constraint = 'jobs_project_one_number' then raise exception 'this project already has a job number'; end if;
    raise;
  end;

  insert into public.job_baseline (job_id, section_id, section_name, sort_order, is_alternate, material_cost_cents,
                                   labour_cost_cents, overhead_cents, material_sell_cents, labour_sell_cents,
                                   sell_cents, labour_hours, labour_material_cost_cents, labour_material_sell_cents)
    select v_job, s.id, s.name, s.sort_order, s.is_alternate, b.material_cost_cents, b.labour_cost_cents,
           b.overhead_cents, b.material_sell_cents, b.labour_sell_cents, b.sell_cents, b.labour_hours,
           coalesce(b.labour_material_cost_cents, 0), coalesce(b.labour_material_sell_cents, 0)
    from jsonb_to_recordset(p_baseline) as b(section_id uuid, material_cost_cents bigint, labour_cost_cents bigint,
                                             labour_hours numeric, overhead_cents bigint, material_sell_cents bigint,
                                             labour_sell_cents bigint, sell_cents bigint,
                                             labour_material_cost_cents bigint, labour_material_sell_cents bigint)
    join public.estimate_sections s on s.id = b.section_id;

  insert into public.tasks (job_id, title, section_id, sort_order)
    select v_job, coalesce(nullif(btrim(section_name), ''), 'General'), section_id, sort_order
    from public.job_baseline where job_id = v_job;

  insert into public.job_materials (job_id, task_id, item_id, description, manufacturer, part_number, unit,
                                    quantity, sort_order, device_type, cable_kind)
    select v_job, t.id, m.item_id, coalesce(m.description, ''), coalesce(i.manufacturer, ''),
           coalesce(i.part_number, ''), coalesce(m.unit, ''), m.quantity, coalesce(m.sort_order, 0),
           m.device_type, m.cable_kind
    from jsonb_to_recordset(p_materials) as m(section_id uuid, item_id uuid, description text, unit text,
                                              quantity numeric, sort_order float8,
                                              device_type public.device_type, cable_kind public.cable_kind)
    join public.tasks t on t.job_id = v_job and t.section_id = m.section_id
    left join public.items i on i.id = m.item_id
    where m.device_type is distinct from 'programming_labour';

  return v_job;
end $$;

-- Same as 20261116000000_supervisor_bid_wall.sql, less the Programming/labour dollars priced as material.
create or replace function public.job_budget(p_job_id uuid default null)
returns table (job_id uuid, estimate_number int, version_no int, project_title text, section_id uuid, section_name text,
               sort_order float8, is_alternate boolean, labour_hours numeric, material_cost_cents bigint,
               material_sell_cents bigint)
language sql stable security definer set search_path = '' as $$
  select j.id, e.estimate_number, v.version_no, p.title, b.section_id, b.section_name, b.sort_order, b.is_alternate,
         b.labour_hours, b.material_cost_cents - b.labour_material_cost_cents,
         b.material_sell_cents - b.labour_material_sell_cents
  from public.jobs j
  join public.estimates e on e.id = j.estimate_id
  join public.estimate_versions v on v.id = j.baseline_version_id
  left join public.estimates p on p.id = j.project_estimate_id
  left join public.job_baseline b on b.job_id = j.id
  where case when p_job_id is null then j.status = 'active' and (private.is_office() or private.is_supervisor())
             else j.id = p_job_id and (private.is_office() or (private.is_supervisor() and j.status = 'active')) end
  order by j.id, b.sort_order, b.section_id nulls last
$$;

-- Same as 20261116000000_supervisor_bid_wall.sql, less any line or component that is Programming/labour by its own
-- type or by its item's current type (definer, so the join sees every item).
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
                       where l.version_id = v.id and l.device_type is distinct from 'programming_labour'
                         and i.device_type is distinct from 'programming_labour'), '[]'::jsonb),
    'components', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'line_id', c.line_id, 'item_id', c.item_id,
                                                                'description', c.description, 'unit', c.unit,
                                                                'quantity_per', c.quantity_per,
                                                                'unit_cost_cents', c.unit_cost_cents, 'sort_order', c.sort_order)
                                             order by c.sort_order, c.id)
                            from public.estimate_line_components c join public.estimate_lines l on l.id = c.line_id
                            left join public.items i on i.id = c.item_id
                            where l.version_id = v.id and c.device_type is distinct from 'programming_labour'
                              and i.device_type is distinct from 'programming_labour'), '[]'::jsonb))
  from public.jobs j
  join public.estimates e on e.id = j.estimate_id
  join public.estimate_versions v on v.id = j.baseline_version_id
  where j.estimate_id = p_estimate_id and j.status <> 'cancelled'
    and (private.is_office() or (private.is_supervisor() and j.status = 'active'))
$$;
