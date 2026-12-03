-- Save estimate lines as an assembly (assembly tags) and Create similar quote. Office only throughout.

-- 1. Assembly tags: lowercased, trimmed, unique, at most 20, each 1–40 characters. The app normalises them before saving.
create function private.tags_ok(p_tags text[]) returns boolean
language sql immutable set search_path = '' as $$
  select count(*) <= 20 and count(t) = count(*) and count(distinct t) = count(*)
     and coalesce(bool_and(t = lower(btrim(t)) and length(t) between 1 and 40), true)
  from unnest(p_tags) t
$$;
revoke all on function private.tags_ok(text[]) from public, anon;
grant execute on function private.tags_ok(text[]) to authenticated;

alter table public.assemblies add column tags text[] not null default '{}'
  constraint assemblies_tags_check check (private.tags_ok(tags));

-- 2. Save as assembly: new catalogue items (free-text lines), the assembly and its parts in one transaction.
-- p_parts: [{ "item_id": uuid, "quantity": n }] or [{ "new_item": { name, unit, measure, unit_cost_cents,
-- labour_hours_per_unit, labour_class_id, device_type, cable_kind }, "quantity": n }]. Quantities are per assembly.
create function public.save_lines_as_assembly(p_name text, p_category text, p_description text, p_tags text[], p_parts jsonb)
returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  v_assembly uuid;
  v_part jsonb;
  v_item uuid;
  v_new jsonb;
  v_qty numeric(12, 3);
  v_sort int := 0;
  v_items uuid[] := '{}';
  v_qtys numeric[] := '{}';
begin
  if not private.is_office() then raise exception 'office only' using errcode = '42501'; end if;
  if btrim(coalesce(p_name, '')) = '' then raise exception 'an assembly needs a name' using errcode = '22023'; end if;
  if jsonb_typeof(p_parts) is distinct from 'array' or jsonb_array_length(p_parts) = 0 then
    raise exception 'an assembly needs at least one part' using errcode = '22023';
  end if;

  -- new items first, so a later failure (a bad tag, a bad part) rolls them back with everything else
  for v_part in select * from jsonb_array_elements(p_parts) loop
    v_qty := (v_part->>'quantity')::numeric;
    if v_qty is null or v_qty <= 0 then raise exception 'each part''s quantity must be more than 0' using errcode = '22023'; end if;
    v_new := v_part->'new_item';
    if v_new is not null then
      if btrim(coalesce(v_new->>'name', '')) = '' then raise exception 'a new item needs a name' using errcode = '22023'; end if;
      insert into public.items (name, category, unit, measure, unit_cost_cents, labour_hours_per_unit, labour_class_id,
                                device_type, cable_kind)
        values (btrim(v_new->>'name'), btrim(coalesce(p_category, '')), coalesce(v_new->>'unit', 'ea'),
                coalesce(v_new->>'measure', 'count')::public.item_measure,
                greatest(coalesce((v_new->>'unit_cost_cents')::numeric, 0), 0),
                greatest(coalesce((v_new->>'labour_hours_per_unit')::numeric, 0), 0),
                (v_new->>'labour_class_id')::uuid, (v_new->>'device_type')::public.device_type,
                (v_new->>'cable_kind')::public.cable_kind)
        returning id into v_item;
    else
      v_item := (v_part->>'item_id')::uuid;
      if v_item is null then raise exception 'a part needs an item' using errcode = '22023'; end if;
    end if;
    v_items := v_items || v_item;
    v_qtys := v_qtys || v_qty;
  end loop;

  insert into public.assemblies (name, category, description, tags)
    values (btrim(p_name), btrim(coalesce(p_category, '')), coalesce(p_description, ''), coalesce(p_tags, '{}'))
    returning id into v_assembly;

  for v_sort in 1 .. cardinality(v_items) loop
    insert into public.assembly_items (assembly_id, item_id, quantity, sort_order)
      values (v_assembly, v_items[v_sort], v_qtys[v_sort], v_sort);
  end loop;
  return v_assembly;
end $$;
revoke all on function public.save_lines_as_assembly(text, text, text, text[], jsonb) from public, anon;
grant execute on function public.save_lines_as_assembly(text, text, text, text[], jsonb) to authenticated;

-- 3. Create similar quote: a fresh draft for another customer and site, with the old quote's current version
-- (sections, lines, settings, proposal options and wording), item costs refreshed from today's catalogue or the new
-- customer's unexpired special cost. No job, acceptance, Jobber, sent state, takeoff or check dismissals come over.
alter table public.estimates add column copied_from uuid null references public.estimates (id) on delete set null;

create function public.copy_estimate(p_estimate_id uuid, p_customer_id uuid, p_property_id uuid, p_title text)
returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  v_src public.estimates;
  v_new uuid;
  v_version uuid;
  v_today date := (now() at time zone 'America/Phoenix')::date;
begin
  if not private.is_office() then raise exception 'office only' using errcode = '42501'; end if;
  select * into v_src from public.estimates where id = p_estimate_id;
  if not found then raise exception 'estimate not found'; end if;
  if v_src.is_project then raise exception 'a project is copied phase by phase' using errcode = '22023'; end if;
  if p_customer_id is null then raise exception 'choose a customer' using errcode = '22023'; end if;
  if p_property_id is not null
     and not exists (select 1 from public.properties where id = p_property_id and customer_id = p_customer_id) then
    raise exception 'that site is not the customer''s' using errcode = '22023';
  end if;

  -- copy_version copies into another estimate without its takeoff links, marks or check dismissals
  v_new := public.create_estimate(coalesce(nullif(btrim(p_title), ''), v_src.title), p_customer_id, p_property_id, p_estimate_id, false);
  update public.estimates set copied_from = p_estimate_id where id = v_new returning current_version_id into v_version;

  insert into public.proposals (version_id, price_display, options, scope, inclusions, exclusions, terms)
    select v_version, price_display, options, scope, inclusions, exclusions, terms
    from public.proposals where version_id = v_src.current_version_id;

  update public.estimate_lines l
    set unit_cost_cents = coalesce(
          (select c.unit_cost_cents from public.customer_item_costs c
            where c.customer_id = p_customer_id and c.item_id = l.item_id and (c.expires_on is null or c.expires_on >= v_today)),
          i.unit_cost_cents)
    from public.items i
    where l.version_id = v_version and i.id = l.item_id;
  update public.estimate_lines set takeoff_style = null, takeoff_item_id = null where version_id = v_version;

  update public.estimate_line_components lc
    set unit_cost_cents = coalesce(
          (select c.unit_cost_cents from public.customer_item_costs c
            where c.customer_id = p_customer_id and c.item_id = lc.item_id and (c.expires_on is null or c.expires_on >= v_today)),
          i.unit_cost_cents)
    from public.items i, public.estimate_lines l
    where l.version_id = v_version and lc.line_id = l.id and i.id = lc.item_id;
  return v_new;
end $$;
revoke all on function public.copy_estimate(uuid, uuid, uuid, text) from public, anon;
grant execute on function public.copy_estimate(uuid, uuid, uuid, text) to authenticated;
