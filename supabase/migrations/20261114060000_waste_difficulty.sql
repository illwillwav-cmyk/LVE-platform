-- Bid-wide material waste (every line that is not a length line) and a labour difficulty multiplier.
-- The existing policies already freeze both on a locked version; table grants cover new columns.
alter table public.company_settings
  add column default_material_waste_bp int not null default 0 check (default_material_waste_bp between 0 and 10000);

alter table public.estimate_versions
  add column material_waste_bp int not null default 0 check (material_waste_bp between 0 and 10000),
  add column labour_difficulty numeric(4,2) not null default 1 check (labour_difficulty > 0 and labour_difficulty <= 5);

-- per-line override; null = the version's
alter table public.estimate_lines
  add column labour_difficulty numeric(4,2) null check (labour_difficulty > 0 and labour_difficulty <= 5);

-- Same functions as before, now carrying the new columns: a revision or template keeps its waste and difficulty,
-- and a new estimate takes the company's material waste. (No company default for difficulty: it starts at 1.)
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
  insert into public.estimate_sections (id, version_id, name, sort_order, is_alternate)
    select (v_sections->>id::text)::uuid, v_new, name, sort_order, is_alternate
    from public.estimate_sections where version_id = p_src_version_id;

  select jsonb_object_agg(id, gen_random_uuid()) into v_lines
    from public.estimate_lines where version_id = p_src_version_id;
  insert into public.estimate_lines (id, version_id, section_id, sort_order, item_id, assembly_id, takeoff_item_id,
                                     description, unit, measure, quantity, run_count, drop_per_run, waste_bp,
                                     unit_cost_cents, labour_hours_per_unit, labour_class_id, labour_rate_cents,
                                     material_markup_bp, labour_markup_bp, labour_difficulty)
    select (v_lines->>id::text)::uuid, v_new, (v_sections->>section_id::text)::uuid, sort_order, item_id, assembly_id,
           -- a takeoff item belongs to its own estimate's drawings, so only a revision keeps the link
           case when v_same_estimate then takeoff_item_id end,
           description, unit, measure, quantity, run_count, drop_per_run, waste_bp,
           unit_cost_cents, labour_hours_per_unit, labour_class_id, labour_rate_cents,
           material_markup_bp, labour_markup_bp, labour_difficulty
    from public.estimate_lines where version_id = p_src_version_id;

  insert into public.estimate_line_components (line_id, item_id, description, unit, quantity_per, unit_cost_cents,
                                               labour_hours_per_unit, labour_class_id, sort_order)
    select (v_lines->>c.line_id::text)::uuid, c.item_id, c.description, c.unit, c.quantity_per, c.unit_cost_cents,
           c.labour_hours_per_unit, c.labour_class_id, c.sort_order
    from public.estimate_line_components c join public.estimate_lines l on l.id = c.line_id
    where l.version_id = p_src_version_id;

  return v_new;
end $$;

create or replace function public.create_estimate(p_title text, p_customer_id uuid default null, p_property_id uuid default null,
                                       p_source_estimate_id uuid default null, p_is_template boolean default false)
returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  v_estimate uuid;
  v_version uuid;
  v_source_version uuid;
begin
  if not private.is_office() then raise exception 'office only' using errcode = '42501'; end if;
  insert into public.estimates (title, customer_id, property_id, is_template, estimate_number)
    values (p_title, p_customer_id, p_property_id, p_is_template,
            case when not p_is_template then nextval('public.estimate_number_seq') end)
  returning id into v_estimate;

  if p_source_estimate_id is not null then
    select current_version_id into v_source_version from public.estimates where id = p_source_estimate_id;
    if v_source_version is null then raise exception 'source estimate not found'; end if;
    v_version := private.copy_version(v_source_version, v_estimate, 1);
  else
    insert into public.estimate_versions (estimate_id, version_no, material_markup_bp, labour_markup_bp, overhead_bp,
                                          tax_bp, cable_waste_bp, material_waste_bp, tax_labour, default_labour_class_id)
      select v_estimate, 1, default_material_markup_bp, default_labour_markup_bp, default_overhead_bp,
             default_tax_bp, default_cable_waste_bp, default_material_waste_bp, default_tax_labour,
             default_labour_class_id
      from public.company_settings
    returning id into v_version;
    insert into public.estimate_labour_rates (version_id, labour_class_id, cost_rate_cents)
      select v_version, id, cost_rate_cents from public.labour_classes where is_active;
    insert into public.estimate_sections (version_id, name, sort_order) values (v_version, 'General', 1);
  end if;

  update public.estimates set current_version_id = v_version where id = v_estimate;
  return v_estimate;
end $$;
