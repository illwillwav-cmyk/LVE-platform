-- Smart layer stage 1, check rules (spec sections 5 and 7). Starter rules 1-27 are seeded; office and supervisors
-- turn them on or off and change their severity and numbers, and add typed rules ("every camera needs 1 mount in the
-- same section"). Every rule change is history. Dismissals ("Ignore here") are per estimate and office only; Revise
-- copies them onto the new section ids.
create type public.check_severity as enum ('note', 'warning');
create type public.check_scope as enum ('section', 'estimate');

create table public.check_rules (
  id uuid primary key default gen_random_uuid(),
  starter_no smallint null unique check (starter_no between 1 and 27),
  enabled boolean not null default true,
  severity public.check_severity not null default 'warning',
  params jsonb not null default '{}' check (jsonb_typeof(params) = 'object'),
  when_type public.device_type null,
  needs_qty numeric(10,2) null check (needs_qty > 0),
  needs_type public.device_type null,
  scope public.check_scope null,
  -- a starter rule has none of the typed fields; a typed rule has all of them
  check ((starter_no is null) = (when_type is not null and needs_qty is not null and needs_type is not null and scope is not null))
);
alter table public.check_rules enable row level security;
create policy check_rules_select on public.check_rules for select to authenticated
  using (private.is_office() or private.is_supervisor());
create policy check_rules_insert on public.check_rules for insert to authenticated
  with check ((private.is_office() or private.is_supervisor()) and starter_no is null);
create policy check_rules_update on public.check_rules for update to authenticated
  using (private.is_office() or private.is_supervisor()) with check (private.is_office() or private.is_supervisor());
create policy check_rules_delete on public.check_rules for delete to authenticated
  using ((private.is_office() or private.is_supervisor()) and starter_no is null);
revoke all on public.check_rules from anon, authenticated;
grant select, insert, update, delete on public.check_rules to authenticated;

insert into public.check_rules (starter_no, severity, params)
  select n, case when n in (8, 13, 17, 18, 27) then 'note' else 'warning' end::public.check_severity,
         case n when 13 then '{"feet":500}' when 19 then '{"max_feet":290}' when 25 then '{"factor":3}'
                when 26 then '{"max_cents_per_ft":500,"min_feet":50}' when 27 then '{"below_pct":30}' else '{}' end::jsonb
  from generate_series(1, 27) n;

create function private.guard_check_rule() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if old.starter_no is not null and (
       new.starter_no is distinct from old.starter_no or new.when_type is distinct from old.when_type
       or new.needs_qty is distinct from old.needs_qty or new.needs_type is distinct from old.needs_type
       or new.scope is distinct from old.scope
       or (select coalesce(array_agg(k order by k), '{}') from jsonb_object_keys(new.params) k)
          is distinct from (select coalesce(array_agg(k order by k), '{}') from jsonb_object_keys(old.params) k)
       or exists (select 1 from jsonb_each(new.params) p
                  where jsonb_typeof(p.value) <> 'number' or p.value::numeric < 0)) then
    raise exception 'a starter rule changes only on/off, severity and its numbers' using errcode = '23514';
  end if;
  return new;
end $$;
revoke execute on function private.guard_check_rule() from public, anon;
create trigger guard_check_rule before update on public.check_rules
  for each row execute function private.guard_check_rule();

-- rule_id has no foreign key, so history outlives a deleted rule
create table public.check_rule_changes (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  rule_id uuid not null,
  action text not null check (action in ('insert', 'update', 'delete')),
  changed_by uuid not null default auth.uid() references public.profiles,
  changed_by_name text not null default '',
  old_row jsonb null,
  new_row jsonb null
);
alter table public.check_rule_changes enable row level security;
create policy check_rule_changes_select on public.check_rule_changes for select to authenticated
  using (private.is_office() or private.is_supervisor());
create policy check_rule_changes_insert on public.check_rule_changes for insert to authenticated
  with check ((private.is_office() or private.is_supervisor()) and changed_by = auth.uid());
revoke all on public.check_rule_changes from anon, authenticated;
grant select, insert on public.check_rule_changes to authenticated;

create function private.log_check_rule_change() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  -- a migration or seed run has no user to name; only signed-in changes are history
  if auth.uid() is null then return null; end if;
  insert into public.check_rule_changes (rule_id, action, changed_by_name, old_row, new_row)
  values (coalesce(new.id, old.id), lower(tg_op),
          coalesce((select full_name from public.profiles where id = auth.uid()), ''),
          case when tg_op <> 'INSERT' then to_jsonb(old) end, case when tg_op <> 'DELETE' then to_jsonb(new) end);
  return null;
end $$;
revoke execute on function private.log_check_rule_change() from public, anon;
create trigger log_check_rule_change after insert or update or delete on public.check_rules
  for each row execute function private.log_check_rule_change();

-- section_id has no foreign key: it names a section of whichever version the dismissal was made on; null = the estimate.
-- part is '' or one half of a two-unit rule ('watts', 'amps'), 'cant', or 'total' (rule 23's estimate result), so each is dismissed
-- on its own shortfall.
create table public.check_dismissals (
  id uuid primary key default gen_random_uuid(),
  estimate_id uuid not null references public.estimates on delete cascade,
  rule_id uuid not null references public.check_rules on delete cascade,
  section_id uuid null,
  part text not null default '' check (part in ('', 'watts', 'amps', 'cant', 'total')),
  shortfall numeric(12,2) not null,
  created_at timestamptz not null default now(),
  created_by uuid not null default auth.uid(),
  unique nulls not distinct (estimate_id, rule_id, section_id, part)
);
alter table public.check_dismissals enable row level security;
create policy check_dismissals_office on public.check_dismissals for all to authenticated
  using (private.is_office()) with check (private.is_office());
revoke all on public.check_dismissals from anon, authenticated;
grant select, insert, update, delete on public.check_dismissals to authenticated;

-- Same as 20261116010000_device_types.sql, plus: a revision copies the estimate's section dismissals onto the new
-- section ids (an estimate-level dismissal already covers every version).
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
