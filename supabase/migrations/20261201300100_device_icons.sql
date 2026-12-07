-- Device icons (spec 2026-12-05-lve-device-icons-design.md, plan 2026-12-05-lve-device-icons.md).
-- A style refines a device type and is picked by hand (never guessed): on the catalog item, overridable on an
-- estimate line. Job Plans show the baseline's typed count marks through job_device_marks (no money, ever), and a
-- device can be dropped on a plan as a pin of kind 'device' (added in 20261201300000_device_pin_kind.sql).

-- ============================================================================
-- 1. Styles
-- ============================================================================
create type public.device_style as enum ('dome', 'bullet', 'turret', 'ptz', 'fisheye', 'multisensor', 'lpr', 'box',
                                         'reader_standard', 'reader_keypad');

-- Reader styles belong to card readers, the rest to cameras. False on a null type, so a check never passes on NULL.
create function private.style_fits(p_type public.device_type, p_style public.device_style) returns boolean
language sql immutable security invoker set search_path = '' as $$
  select coalesce(case when p_style in ('reader_standard', 'reader_keypad') then p_type = 'card_reader'
                       else p_type = 'camera' end, false)
$$;
revoke execute on function private.style_fits(public.device_type, public.device_style) from public, anon;
grant execute on function private.style_fits(public.device_type, public.device_style) to authenticated, service_role;

alter table public.items add column device_style public.device_style null,
  add constraint items_device_style_fits check (device_style is null or private.style_fits(device_type, device_style));
-- null: the item's style. The line's own type or else its item's is checked by estimate_lines_style_fits below.
alter table public.estimate_lines add column device_style public.device_style null;

-- A style set to one that doesn't fit is refused. A type (or item) changed under a style that no longer fits drops the
-- style, so retyping in the Items grid, bulk set or the estimate keeps working. Items: the check refuses the rest.
create function private.items_style_follows_type() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if new.device_style is not distinct from old.device_style and not private.style_fits(new.device_type, new.device_style) then
    new.device_style := null;
  end if;
  return new;
end $$;
revoke execute on function private.items_style_follows_type() from public, anon;
create trigger items_style_follows_type before update of device_type on public.items
  for each row when (new.device_style is not null) execute function private.items_style_follows_type();

-- A check can't read items. Invoker: lines are written by the office, which reads every item.
create function private.estimate_lines_style_fits() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if new.device_style is not null and not private.style_fits(
       coalesce(new.device_type, (select i.device_type from public.items i where i.id = new.item_id)), new.device_style) then
    if tg_op = 'UPDATE' and new.device_style is not distinct from old.device_style then
      new.device_style := null;
    else
      raise exception 'that style does not fit the line''s device type' using errcode = '23514';
    end if;
  end if;
  return new;
end $$;
revoke execute on function private.estimate_lines_style_fits() from public, anon;
create trigger estimate_lines_style_fits before insert or update of device_style, device_type, item_id on public.estimate_lines
  for each row execute function private.estimate_lines_style_fits();

-- Same as 20261116030000_checks.sql, plus estimate_lines.device_style, so a revision keeps a line's override.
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

  if v_same_estimate then
    insert into public.check_dismissals (estimate_id, rule_id, section_id, part, shortfall)
      select d.estimate_id, d.rule_id, (v_sections ->> d.section_id::text)::uuid, d.part, d.shortfall from public.check_dismissals d
      where d.estimate_id = p_dst_estimate_id and v_sections ? d.section_id::text
    on conflict do nothing;
  end if;

  select jsonb_object_agg(id, gen_random_uuid()) into v_lines
    from public.estimate_lines where version_id = p_src_version_id;
  insert into public.estimate_lines (id, version_id, section_id, sort_order, item_id, assembly_id, takeoff_item_id,
                                     description, unit, measure, quantity, run_count, drop_per_run, waste_bp,
                                     unit_cost_cents, labour_hours_per_unit, labour_class_id, labour_rate_cents,
                                     material_markup_bp, labour_markup_bp, labour_difficulty, takeoff_style,
                                     device_type, cable_kind, device_style)
    select (v_lines->>l.id::text)::uuid, v_new, (v_sections->>l.section_id::text)::uuid, l.sort_order, l.item_id, l.assembly_id,
           -- a takeoff item belongs to its own estimate's drawings, so only a revision keeps the link
           case when v_same_estimate then l.takeoff_item_id end,
           l.description, l.unit, l.measure, l.quantity, l.run_count, l.drop_per_run, l.waste_bp,
           l.unit_cost_cents, l.labour_hours_per_unit, l.labour_class_id, l.labour_rate_cents,
           l.material_markup_bp, l.labour_markup_bp, l.labour_difficulty, l.takeoff_style,
           l.device_type, l.cable_kind,
           -- an item retyped under the line's style leaves it stale (only the line's own retype drops it); drop it here
           case when private.style_fits(coalesce(l.device_type, i.device_type), l.device_style) then l.device_style end
    from public.estimate_lines l left join public.items i on i.id = l.item_id where l.version_id = p_src_version_id;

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

-- ============================================================================
-- 2. Device pins: a device type (and maybe a style), a label and a note; no other target.
-- ============================================================================
alter table public.plan_pins add column device_type public.device_type null, add column device_style public.device_style null,
  add column label text not null default '', add column note text not null default '';
alter table public.plan_pins drop constraint plan_pins_target;
alter table public.plan_pins add constraint plan_pins_target
  check ((kind = 'task') = (task_id is not null) and (kind = 'problem') = (roadblock_id is not null)
         and (kind = 'photo') = (job_file_id is not null) and (kind = 'rfi') = (rfi_id is not null)
         and (kind = 'device') = (device_type is not null)
         and (device_style is null or private.style_fits(device_type, device_style)));

-- A slot loaded from the prints remembers its takeoff mark, so the plans label agrees with the registry.
alter table public.device_slots add column takeoff_mark_id uuid null references public.takeoff_marks on delete set null;
create index device_slots_takeoff_mark_id_idx on public.device_slots (takeoff_mark_id) where takeoff_mark_id is not null;

-- Slots loaded before this migration have no mark. Link the n-th slot of a job (sort_order) to the n-th mark it was
-- numbered from, in lib/device-slots' slotsFromTakeoff order (recordable count marks of accepted sections; drawing
-- created, page, y desc, x, rounded; ties by id), where the types agree. Unlinked slots are left alone.
create function private.link_device_slots() returns void
language sql security invoker set search_path = '' as $$
  with jobs as (select distinct job_id from public.device_slots where takeoff_mark_id is null),
  marks as (
    select j.id as job_id, m.id as mark_id, t.type,
           row_number() over (partition by j.id order by d.created_at, ts.page_no, round((m.points -> 0 ->> 1)::numeric) desc,
                                                         round((m.points -> 0 ->> 0)::numeric), m.id) as n
    from jobs u
    join public.jobs j on j.id = u.job_id
    join public.job_baseline b on b.job_id = j.id
    join public.estimate_lines l on l.section_id = b.section_id and l.version_id = j.baseline_version_id
    left join public.items i on i.id = l.item_id
    cross join lateral (select coalesce(l.device_type, i.device_type) as type) t
    join public.takeoff_marks m on m.line_id = l.id
    join public.takeoff_sheets ts on ts.id = m.sheet_id
    join public.takeoff_drawings d on d.id = ts.drawing_id and d.estimate_id = j.estimate_id
    where l.measure = 'count' and jsonb_typeof(m.points) = 'array' and jsonb_array_length(m.points) = 1
      -- lib/devices RECORDABLE
      and t.type in ('camera', 'card_reader', 'access_controller', 'wap', 'poe_switch', 'nvr', 'intrusion_panel', 'keypad',
                     'intercom', 'gate_operator', 'display', 'amplifier', 'ups', 'media_converter', 'lock_power_supply',
                     'camera_power_supply')
  ),
  slots as (
    select s.id, s.job_id, s.device_type, row_number() over (partition by s.job_id order by s.sort_order, s.id) as n
    from public.device_slots s join jobs u on u.job_id = s.job_id
  )
  update public.device_slots s set takeoff_mark_id = m.mark_id
  from slots o join marks m on m.job_id = o.job_id and m.n = o.n and m.type = o.device_type
  where s.id = o.id and s.takeoff_mark_id is null
$$;
revoke execute on function private.link_device_slots() from public, anon, authenticated;
select private.link_device_slots();

-- Who drops one: as task and problem pins (private.can_pin). Moving and deleting use move_pin and delete_pin.
create function public.create_pinned_device(p_job uuid, p_sheet uuid, p_x numeric, p_y numeric, p_type public.device_type,
                                            p_style public.device_style default null, p_label text default '',
                                            p_note text default '') returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_pin uuid;
begin
  if not private.can_pin(p_job) then raise exception 'you cannot pin on this job' using errcode = '42501'; end if;
  if p_style is not null and not private.style_fits(p_type, p_style) then
    raise exception 'that style does not fit the device type' using errcode = '23514';
  end if;
  insert into public.plan_pins (job_id, sheet_id, x, y, kind, device_type, device_style, label, note)
    values (p_job, p_sheet, p_x, p_y, 'device', p_type, p_style, btrim(coalesce(p_label, '')), btrim(coalesce(p_note, '')))
    returning id into v_pin;
  return v_pin;
end $$;

-- ============================================================================
-- 3. The Devices layer: count marks (one point) of the job's baseline version, on lines of its accepted sections
--    (job_baseline), whose line or item has a device type other than 'other' (untyped, as in takeoff). Read past RLS (takeoff is office-only), so gated by
--    private.sees_job, and returns geometry, type, style, name and label only: no cost, price or quantity.
--    Types and styles are the current line's and item's, never copies; a style shows only while it fits the type.
-- ============================================================================
create function public.job_device_marks(p_job uuid)
returns table (mark_id uuid, job_sheet_id uuid, x numeric, y numeric, device_type public.device_type,
               device_style public.device_style, item_name text, slot_label text)
language sql stable security definer set search_path = '' as $$
  select m.id, js.id, (m.points -> 0 ->> 0)::numeric as x, (m.points -> 0 ->> 1)::numeric as y, t.type,
         case when private.style_fits(t.type, t.style) then t.style end,
         coalesce(nullif(i.name, ''), l.description),
         (select s.label from public.device_slots s where s.job_id = p_job and s.takeoff_mark_id = m.id
          order by s.sort_order, s.id limit 1)
  from public.jobs j
  join public.job_baseline b on b.job_id = j.id
  join public.estimate_lines l on l.section_id = b.section_id and l.version_id = j.baseline_version_id
  left join public.items i on i.id = l.item_id
  cross join lateral (select coalesce(l.device_type, i.device_type) as type, coalesce(l.device_style, i.device_style) as style) t
  join public.takeoff_marks m on m.line_id = l.id
  join public.job_sheets js on js.job_id = j.id and js.takeoff_sheet_id = m.sheet_id
  where j.id = p_job and private.sees_job(p_job)
    and t.type is not null and t.type <> 'other' and l.measure = 'count' and jsonb_array_length(m.points) = 1
  order by js.sort_order, y desc, x
$$;

revoke execute on function public.create_pinned_device(uuid, uuid, numeric, numeric, public.device_type, public.device_style, text, text),
  public.job_device_marks(uuid) from public, anon;
grant execute on function public.create_pinned_device(uuid, uuid, numeric, numeric, public.device_type, public.device_style, text, text),
  public.job_device_marks(uuid) to authenticated;
