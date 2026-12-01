-- Smart layer stage 1, house standards (spec section 3): cable feet per device, the takeoff service loop, waste,
-- material markup and a margin floor. They live on company_settings, which stays office only; a supervisor reads
-- and saves the nine standards only through the two definer functions below, never labour markup or overhead.
alter table public.company_settings
  add column cable_ft_per_camera int not null default 150 check (cable_ft_per_camera between 0 and 5000),
  add column cable_ft_per_wap int not null default 150 check (cable_ft_per_wap between 0 and 5000),
  add column cable_ft_per_drop int not null default 150 check (cable_ft_per_drop between 0 and 5000),
  add column cable_ft_per_reader int not null default 150 check (cable_ft_per_reader between 0 and 5000),
  add column service_loop_ft int not null default 10 check (service_loop_ft between 0 and 100),
  add column margin_floor_bp int not null default 2000 check (margin_floor_bp between 0 and 10000);

-- One row per changed field. office_only rows (labour markup, overhead) are never shown to a supervisor.
create table public.house_standard_changes (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  field text not null,
  old_value numeric null,
  new_value numeric null,
  office_only boolean not null,
  changed_by uuid not null default auth.uid() references public.profiles,
  changed_by_name text not null default ''
);
alter table public.house_standard_changes enable row level security;
create policy house_standard_changes_select on public.house_standard_changes for select to authenticated
  using (private.is_office() or (private.is_supervisor() and not office_only));
-- A supervisor's rows come from the definer save, which writes as the function owner.
create policy house_standard_changes_insert on public.house_standard_changes for insert to authenticated
  with check (private.is_office());
revoke all on public.house_standard_changes from anon, authenticated;
grant select, insert on public.house_standard_changes to authenticated;

create function private.log_house_standards() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare
  v_old jsonb := to_jsonb(old);
  v_new jsonb := to_jsonb(new);
  v_name text;
  f text;
begin
  -- A migration or seed run has no user to name; only signed-in changes are history.
  if auth.uid() is null then return null; end if;
  v_name := coalesce((select full_name from public.profiles where id = auth.uid()), '');
  foreach f in array array['cable_ft_per_camera','cable_ft_per_wap','cable_ft_per_drop','cable_ft_per_reader',
                           'service_loop_ft','default_cable_waste_bp','default_material_waste_bp',
                           'default_material_markup_bp','margin_floor_bp','default_labour_markup_bp','default_overhead_bp'] loop
    if v_old -> f is distinct from v_new -> f then
      insert into public.house_standard_changes (field, old_value, new_value, office_only, changed_by_name)
      values (f, (v_old ->> f)::numeric, (v_new ->> f)::numeric,
              f in ('default_labour_markup_bp','default_overhead_bp'), v_name);
    end if;
  end loop;
  return null;
end $$;
create trigger log_house_standards after update on public.company_settings
  for each row execute function private.log_house_standards();

-- No rows unless office or supervisor. Never labour markup, overhead or a class rate.
create function public.house_standards()
returns table (cable_ft_per_camera int, cable_ft_per_wap int, cable_ft_per_drop int, cable_ft_per_reader int,
               service_loop_ft int, default_cable_waste_bp int, default_material_waste_bp int,
               default_material_markup_bp int, margin_floor_bp int)
language sql stable security definer set search_path = '' as $$
  select cs.cable_ft_per_camera, cs.cable_ft_per_wap, cs.cable_ft_per_drop, cs.cable_ft_per_reader, cs.service_loop_ft,
         cs.default_cable_waste_bp, cs.default_material_waste_bp, cs.default_material_markup_bp, cs.margin_floor_bp
  from public.company_settings cs
  where private.is_office() or private.is_supervisor()
$$;
revoke execute on function public.house_standards() from public, anon;
grant execute on function public.house_standards() to authenticated;

-- Saves only the keys given, and only these nine.
create function public.save_house_standards(p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  k text;
begin
  if not (private.is_office() or private.is_supervisor()) then
    raise exception 'office or supervisor only' using errcode = '42501';
  end if;
  for k in select jsonb_object_keys(p) loop
    if k not in ('cable_ft_per_camera','cable_ft_per_wap','cable_ft_per_drop','cable_ft_per_reader','service_loop_ft',
                 'default_cable_waste_bp','default_material_waste_bp','default_material_markup_bp','margin_floor_bp') then
      raise exception 'not a house standard: %', k using errcode = '22023';
    end if;
  end loop;
  update public.company_settings set
    cable_ft_per_camera = coalesce((p ->> 'cable_ft_per_camera')::int, cable_ft_per_camera),
    cable_ft_per_wap = coalesce((p ->> 'cable_ft_per_wap')::int, cable_ft_per_wap),
    cable_ft_per_drop = coalesce((p ->> 'cable_ft_per_drop')::int, cable_ft_per_drop),
    cable_ft_per_reader = coalesce((p ->> 'cable_ft_per_reader')::int, cable_ft_per_reader),
    service_loop_ft = coalesce((p ->> 'service_loop_ft')::int, service_loop_ft),
    default_cable_waste_bp = coalesce((p ->> 'default_cable_waste_bp')::int, default_cable_waste_bp),
    default_material_waste_bp = coalesce((p ->> 'default_material_waste_bp')::int, default_material_waste_bp),
    default_material_markup_bp = coalesce((p ->> 'default_material_markup_bp')::int, default_material_markup_bp),
    margin_floor_bp = coalesce((p ->> 'margin_floor_bp')::int, margin_floor_bp)
  where id;
end $$;
revoke execute on function public.save_house_standards(jsonb) from public, anon;
grant execute on function public.save_house_standards(jsonb) to authenticated;
