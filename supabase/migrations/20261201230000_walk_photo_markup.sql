-- Job walk photo markup (design 2026-12-03): storage_path stays the photo everyone sees (the marked-up copy once marked);
-- original_path keeps the untouched photo and markup the marks (fractions of the photo), so a markup can be reopened.
-- Both null on an unmarked photo. RLS is unchanged: office and supervisors only.
alter table public.job_walk_photos
  add column original_path text null,
  add column markup jsonb null,
  add constraint job_walk_photos_original_in_walk check (original_path is null or starts_with(original_path, walk_id::text || '/')),
  add constraint job_walk_photos_markup_shape check (
    markup is null or (jsonb_typeof(markup) = 'array' and jsonb_array_length(markup) <= 200)
  );

-- A walk item that isn't in the catalog carries its maker and part number into the estimate line's description, so the
-- office sees them when it presses Add to catalog (estimate lines have no maker or part number columns). Otherwise as
-- 20261128000100.
create or replace function public.convert_job_walk_to_estimate(p_walk_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_walk public.job_walks%rowtype;
  v_est_id uuid;
  v_ver_id uuid;
  v_cs record;
  v_cat record;
  v_sec_id uuid;
  v_sec_sort int := 0;
  v_line_sort int;
  v_item record;
  v_desc text;
  v_sec_name text;
  v_sec_kind text;
  v_default_class uuid;
begin
  if not private.is_office() then
    raise exception 'Office access required to convert a job walk into an estimate' using errcode = '42501';
  end if;

  select * into v_walk from public.job_walks where id = p_walk_id;
  if not found then
    raise exception 'Job walk not found' using errcode = 'P0002';
  end if;

  if v_walk.converted_estimate_id is not null then
    return v_walk.converted_estimate_id;
  end if;

  -- An estimate needs a customer: a prospect typed on the walk is added as a customer first.
  if v_walk.customer_id is null then
    raise exception 'Choose the customer and site on the walk before making an estimate' using errcode = '23514';
  end if;

  select * into v_cs from public.company_settings limit 1;
  select id into v_default_class from public.labour_classes where is_active order by sort_order, name limit 1;

  insert into public.estimates (title, customer_id, property_id, estimator_id, status, estimate_number)
  values (
    coalesce(nullif(btrim(v_walk.title), ''), 'Job Walk Estimate'),
    v_walk.customer_id,
    v_walk.property_id,
    auth.uid(),
    'draft',
    nextval('public.estimate_number_seq')
  )
  returning id into v_est_id;

  insert into public.estimate_versions (
    estimate_id, version_no, material_markup_bp, labour_markup_bp, overhead_bp, tax_bp,
    cable_waste_bp, material_waste_bp, labour_difficulty, tax_labour, default_labour_class_id
  )
  values (
    v_est_id, 1,
    coalesce(v_cs.default_material_markup_bp, 4000),
    coalesce(v_cs.default_labour_markup_bp, 0),
    coalesce(v_cs.default_overhead_bp, 0),
    coalesce(v_cs.default_tax_bp, 850),
    coalesce(v_cs.default_cable_waste_bp, 1000),
    coalesce(v_cs.default_material_waste_bp, 0),
    1, false, v_default_class
  )
  returning id into v_ver_id;

  update public.estimates set current_version_id = v_ver_id where id = v_est_id;

  insert into public.estimate_labour_rates (version_id, labour_class_id, cost_rate_cents)
  select v_ver_id, lc.id, lc.cost_rate_cents
  from public.labour_classes lc where lc.is_active;

  -- Group walk items cleanly into estimate sections by category
  for v_cat in
    select category from public.job_walk_items where walk_id = p_walk_id
    group by category
    order by case category when 'device' then 1 when 'pathway' then 2 when 'cable' then 3 when 'material' then 4 else 5 end
  loop
    v_sec_sort := v_sec_sort + 1;
    v_sec_name := case v_cat.category
      when 'device' then 'Devices & Equipment'
      when 'pathway' then 'Pathways'
      when 'cable' then 'Cabling'
      when 'material' then 'Materials'
      else 'Other'
    end;
    v_sec_kind := case v_cat.category when 'device' then 'cameras' else 'other' end;

    insert into public.estimate_sections (version_id, name, sort_order, is_alternate, kind)
    values (v_ver_id, v_sec_name, v_sec_sort, false, v_sec_kind::public.section_kind)
    returning id into v_sec_id;

    v_line_sort := 0;
    for v_item in
      select wi.*, i.unit_cost_cents as cat_cost, i.labour_hours_per_unit as cat_hours, i.labour_class_id as cat_class,
             i.device_type as cat_device, i.cable_kind as cat_cable
      from public.job_walk_items wi left join public.items i on i.id = wi.item_id
      where wi.walk_id = p_walk_id and wi.category = v_cat.category
      order by wi.sort_order, wi.created_at
    loop
      v_line_sort := v_line_sort + 1;
      v_desc := trim(concat_ws(' — ',
        nullif(concat_ws(' ', nullif(v_item.description, ''),
          case when v_item.item_id is null and trim(concat_ws(' ', nullif(v_item.manufacturer, ''), nullif(v_item.part_number, ''))) <> ''
            then '(' || trim(concat_ws(' ', nullif(v_item.manufacturer, ''), nullif(v_item.part_number, ''))) || ')' end), ''),
        nullif(v_item.location_label, ''),
        case when v_item.cable_run_ft is not null and v_item.cable_run_ft > 0 then v_item.cable_run_ft::text || ' ft' else null end,
        nullif(v_item.mount_notes, '')
      ));

      insert into public.estimate_lines (
        version_id, section_id, sort_order, item_id, description, unit, measure, quantity,
        unit_cost_cents, labour_hours_per_unit, labour_class_id, device_type, cable_kind
      )
      values (
        v_ver_id, v_sec_id, v_line_sort, v_item.item_id,
        coalesce(nullif(v_desc, ''), 'Walk Item'),
        coalesce(nullif(v_item.unit, ''), 'ea'),
        'count'::public.item_measure,
        v_item.quantity,
        coalesce(v_item.cat_cost, 0),
        case when v_item.est_hours > 0 then v_item.est_hours else coalesce(v_item.cat_hours, 0) end,
        coalesce(v_item.cat_class, v_default_class),
        coalesce(v_item.cat_device, 'other'::public.device_type),
        v_item.cat_cable
      );
    end loop;
  end loop;

  -- Pre-populate Proposal Scope with the walk notes
  insert into public.proposals (version_id, scope, inclusions, exclusions, terms)
  values (
    v_ver_id,
    trim(concat_ws(E'\n\n', nullif(v_walk.scope_notes, ''), case when v_walk.site_conditions <> '' then 'Site conditions: ' || v_walk.site_conditions else null end)),
    coalesce(v_cs.default_inclusions, ''),
    coalesce(v_cs.default_exclusions, ''),
    coalesce(v_cs.default_terms, '')
  )
  on conflict (version_id) do nothing;

  update public.job_walks
  set status = 'converted', converted_estimate_id = v_est_id
  where id = p_walk_id;

  return v_est_id;
end;
$$;


revoke all on function public.convert_job_walk_to_estimate(uuid) from public, anon;
grant execute on function public.convert_job_walk_to_estimate(uuid) to authenticated;
