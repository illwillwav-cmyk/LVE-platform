-- Stage 3b: a project is a main estimate (no lines, no value of its own) with numbered phase estimates under it.

alter table public.estimates
  add column is_project boolean not null default false,
  add column parent_estimate_id uuid null,
  add column phase_no int null,
  add constraint estimates_parent_estimate_id_fkey foreign key (parent_estimate_id) references public.estimates (id),
  add constraint estimates_phase_pair check ((parent_estimate_id is null) = (phase_no is null)),
  add constraint estimates_phase_no_range check (phase_no between 1 and 999),
  add constraint estimates_phase_no_key unique (parent_estimate_id, phase_no),
  add constraint estimates_project_shape check (not is_project or
    (parent_estimate_id is null and not is_template and value_cents = 0 and status in ('draft', 'sent', 'viewed')));

-- Links are set once (by add_phase) and never change. A raw update that follows the rules can at worst do what add_phase does.
create function private.guard_estimate_phase() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if new.is_project <> old.is_project
       or (old.parent_estimate_id is not null
           and (new.parent_estimate_id, new.phase_no) is distinct from (old.parent_estimate_id, old.phase_no)) then
      raise exception 'project and phase links cannot change';
    end if;
  end if;
  if new.parent_estimate_id is not null and (tg_op = 'INSERT' or old.parent_estimate_id is null) then
    if not exists (select 1 from public.estimates where id = new.parent_estimate_id and is_project) then
      raise exception 'parent is not a project';
    end if;
    if new.is_template then raise exception 'a template cannot be a phase'; end if;
    if new.phase_no is distinct from (select coalesce(max(phase_no), 0) + 1 from public.estimates
                                      where parent_estimate_id = new.parent_estimate_id) then
      raise exception 'phase numbers run in order';
    end if;
    if tg_op = 'UPDATE' and (old.status <> 'draft' or exists (select 1 from public.jobs where estimate_id = new.id)) then
      raise exception 'only a draft estimate with no job can become a phase';
    end if;
  end if;
  return new;
end $$;
revoke execute on function private.guard_estimate_phase() from public, anon;
create trigger estimates_phase_guard before insert or update on public.estimates
  for each row execute function private.guard_estimate_phase();

-- A line needs a section of its version (R13), so no section means no line and no value.
create function private.guard_project_sections() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if exists (select 1 from public.estimate_versions v join public.estimates e on e.id = v.estimate_id
             where v.id = new.version_id and e.is_project) then
    raise exception 'a project estimate has no lines of its own';
  end if;
  return new;
end $$;
revoke execute on function private.guard_project_sections() from public, anon;
create trigger estimate_sections_project_guard before insert on public.estimate_sections
  for each row execute function private.guard_project_sections();

create function public.create_project(p_title text, p_customer_id uuid, p_property_id uuid default null) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  v_estimate uuid;
  v_version uuid;
begin
  if not private.is_office() then raise exception 'office only' using errcode = '42501'; end if;
  insert into public.estimates (title, customer_id, property_id, is_project, estimate_number)
    values (p_title, p_customer_id, p_property_id, true, nextval('public.estimate_number_seq'))
  returning id into v_estimate;
  -- the version exists only for the whole-project proposal: no labour rates, no section
  insert into public.estimate_versions (estimate_id, version_no, material_markup_bp, labour_markup_bp, overhead_bp,
                                        tax_bp, cable_waste_bp, material_waste_bp, tax_labour, default_labour_class_id)
    select v_estimate, 1, default_material_markup_bp, default_labour_markup_bp, default_overhead_bp,
           default_tax_bp, default_cable_waste_bp, default_material_waste_bp, default_tax_labour,
           default_labour_class_id
    from public.company_settings
  returning id into v_version;
  update public.estimates set current_version_id = v_version where id = v_estimate;
  return v_estimate;
end $$;

create function public.add_phase(p_project_id uuid, p_title text, p_source_estimate_id uuid default null) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  v_project public.estimates;
  v_no int;
  v_id uuid;
begin
  if not private.is_office() then raise exception 'office only' using errcode = '42501'; end if;
  select * into v_project from public.estimates where id = p_project_id for update;
  if not found or not v_project.is_project then raise exception 'project not found'; end if;
  -- the row lock serialises this; estimates are never deleted, so a number is never reused
  select coalesce(max(phase_no), 0) + 1 into v_no from public.estimates where parent_estimate_id = p_project_id;
  if v_no > 999 then raise exception 'a project can have at most 999 phases'; end if;
  v_id := public.create_estimate(p_title, v_project.customer_id, v_project.property_id, p_source_estimate_id);
  update public.estimates set parent_estimate_id = p_project_id, phase_no = v_no where id = v_id;
  return v_id;
end $$;

revoke execute on function public.create_project(text, uuid, uuid), public.add_phase(uuid, text, uuid) from public, anon;
grant execute on function public.create_project(text, uuid, uuid), public.add_phase(uuid, text, uuid) to authenticated;
