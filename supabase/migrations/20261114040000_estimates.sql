create type public.estimate_status as enum ('draft', 'sent', 'viewed', 'accepted', 'declined', 'expired');

create sequence public.estimate_number_seq start 1001;

create table public.estimates (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  estimate_number int null unique,
  is_template boolean not null default false,
  title text not null default '',
  customer_id uuid null references public.customers,
  property_id uuid null references public.properties,
  estimator_id uuid not null default auth.uid() references public.profiles,
  status public.estimate_status not null default 'draft',
  bid_due_date date null,
  current_version_id uuid null,   -- foreign key added below, once estimate_versions exists
  accepted_alternate_ids uuid[] not null default '{}',
  accepted_at timestamptz null,
  value_cents bigint not null default 0,
  check (is_template or (customer_id is not null and estimate_number is not null))
);
create index estimates_status_idx on public.estimates (status);

create table public.estimate_versions (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  estimate_id uuid not null references public.estimates on delete cascade,
  version_no int not null,
  material_markup_bp int not null,
  labour_markup_bp int not null,
  overhead_bp int not null,
  tax_bp int not null,
  cable_waste_bp int not null,
  tax_labour boolean not null,
  default_labour_class_id uuid null references public.labour_classes,
  locked_at timestamptz null,
  unique (estimate_id, version_no),
  unique (id, estimate_id)
);
-- R11: the current version must be one of this estimate's own versions
alter table public.estimates add foreign key (current_version_id, id) references public.estimate_versions (id, estimate_id);

create table public.estimate_labour_rates (
  version_id uuid not null references public.estimate_versions on delete cascade,
  labour_class_id uuid not null references public.labour_classes,
  cost_rate_cents int not null,
  primary key (version_id, labour_class_id)
);

create table public.estimate_sections (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  version_id uuid not null references public.estimate_versions on delete cascade,
  name text not null default '',
  sort_order float8 not null,
  is_alternate boolean not null default false,
  unique (id, version_id)
);
create index estimate_sections_version_id_idx on public.estimate_sections (version_id);

create table public.estimate_lines (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  version_id uuid not null references public.estimate_versions on delete cascade,
  section_id uuid not null,
  sort_order float8 not null,
  -- R12: restrict, not set null; a cascade would rewrite a locked version. Retire library rows with is_active.
  item_id uuid null references public.items on delete restrict,
  assembly_id uuid null references public.assemblies on delete restrict,
  takeoff_item_id uuid null,   -- stage 2 link; no foreign key until that table exists
  description text not null default '',
  unit text not null default '',
  measure public.item_measure not null default 'count',
  quantity numeric(12,2) not null default 1,   -- may be negative (deduct)
  run_count int null,
  drop_per_run numeric(8,2) null,
  waste_bp int null,
  unit_cost_cents numeric(12,4) not null default 0,
  labour_hours_per_unit numeric(10,4) not null default 0,
  labour_class_id uuid null references public.labour_classes,
  labour_rate_cents int null,
  material_markup_bp int null,
  labour_markup_bp int null,
  -- R13: a line sits only in a section of its own version
  foreign key (section_id, version_id) references public.estimate_sections (id, version_id) on delete cascade
);
create index estimate_lines_version_id_idx on public.estimate_lines (version_id);

create table public.estimate_line_components (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  line_id uuid not null references public.estimate_lines on delete cascade,
  item_id uuid null references public.items on delete restrict,   -- R12
  description text not null default '',
  unit text not null default '',
  quantity_per numeric(12,3) not null,
  unit_cost_cents numeric(12,4) not null,
  labour_hours_per_unit numeric(10,4) not null,
  labour_class_id uuid null references public.labour_classes,
  sort_order float8 not null default 0
);
create index estimate_line_components_line_id_idx on public.estimate_line_components (line_id);

-- A version's contents may change only while it is unlocked; once locked (accepted) it is the frozen baseline.
create function private.version_editable(p_version_id uuid) returns boolean
language sql stable security invoker set search_path = '' as $$
  select private.is_office()
     and exists (select 1 from public.estimate_versions where id = p_version_id and locked_at is null)
$$;
revoke execute on function private.version_editable(uuid) from public, anon;
grant execute on function private.version_editable(uuid) to authenticated;

-- office-only (tech pricing rule); every table hanging off a version is writable only while that version is unlocked
alter table public.estimates enable row level security;
create policy estimates_select on public.estimates for select to authenticated using (private.is_office());
create policy estimates_insert on public.estimates for insert to authenticated with check (private.is_office());
create policy estimates_update on public.estimates for update to authenticated
  using (private.is_office()) with check (private.is_office());
-- Only templates may be deleted, and never one holding a locked version: the cascade would bypass the version policies.
create policy estimates_delete on public.estimates for delete to authenticated
  using (private.is_office() and is_template and not exists (
    select 1 from public.estimate_versions v where v.estimate_id = estimates.id and v.locked_at is not null));

alter table public.estimate_versions enable row level security;
create policy estimate_versions_select on public.estimate_versions for select to authenticated using (private.is_office());
create policy estimate_versions_insert on public.estimate_versions for insert to authenticated with check (private.is_office());
-- Against the column, not version_editable: an update may set locked_at, but a locked row can never change again.
create policy estimate_versions_update on public.estimate_versions for update to authenticated
  using (private.is_office() and locked_at is null) with check (private.is_office());
create policy estimate_versions_delete on public.estimate_versions for delete to authenticated
  using (private.is_office() and locked_at is null);

alter table public.estimate_labour_rates enable row level security;
create policy estimate_labour_rates_select on public.estimate_labour_rates for select to authenticated using (private.is_office());
create policy estimate_labour_rates_insert on public.estimate_labour_rates for insert to authenticated
  with check (private.version_editable(version_id));
create policy estimate_labour_rates_update on public.estimate_labour_rates for update to authenticated
  using (private.version_editable(version_id)) with check (private.version_editable(version_id));
create policy estimate_labour_rates_delete on public.estimate_labour_rates for delete to authenticated
  using (private.version_editable(version_id));

alter table public.estimate_sections enable row level security;
create policy estimate_sections_select on public.estimate_sections for select to authenticated using (private.is_office());
create policy estimate_sections_insert on public.estimate_sections for insert to authenticated
  with check (private.version_editable(version_id));
create policy estimate_sections_update on public.estimate_sections for update to authenticated
  using (private.version_editable(version_id)) with check (private.version_editable(version_id));
create policy estimate_sections_delete on public.estimate_sections for delete to authenticated
  using (private.version_editable(version_id));

alter table public.estimate_lines enable row level security;
create policy estimate_lines_select on public.estimate_lines for select to authenticated using (private.is_office());
create policy estimate_lines_insert on public.estimate_lines for insert to authenticated
  with check (private.version_editable(version_id));
create policy estimate_lines_update on public.estimate_lines for update to authenticated
  using (private.version_editable(version_id)) with check (private.version_editable(version_id));
create policy estimate_lines_delete on public.estimate_lines for delete to authenticated
  using (private.version_editable(version_id));

alter table public.estimate_line_components enable row level security;
create policy estimate_line_components_select on public.estimate_line_components for select to authenticated
  using (private.is_office());
create policy estimate_line_components_insert on public.estimate_line_components for insert to authenticated
  with check (private.version_editable((select l.version_id from public.estimate_lines l where l.id = line_id)));
create policy estimate_line_components_update on public.estimate_line_components for update to authenticated
  using (private.version_editable((select l.version_id from public.estimate_lines l where l.id = line_id)))
  with check (private.version_editable((select l.version_id from public.estimate_lines l where l.id = line_id)));
create policy estimate_line_components_delete on public.estimate_line_components for delete to authenticated
  using (private.version_editable((select l.version_id from public.estimate_lines l where l.id = line_id)));

-- R10: drop default grants (incl. TRUNCATE) before granting what is needed
revoke all on public.estimates, public.estimate_versions, public.estimate_labour_rates, public.estimate_sections,
  public.estimate_lines, public.estimate_line_components from anon, authenticated;
grant select, insert, update, delete on public.estimates, public.estimate_versions, public.estimate_labour_rates,
  public.estimate_sections, public.estimate_lines, public.estimate_line_components to authenticated;
revoke all on sequence public.estimate_number_seq from anon, authenticated;
grant usage on sequence public.estimate_number_seq to authenticated;

-- Copies a version (unlocked) with its rates, sections, lines and components under new ids.
create function private.copy_version(p_src_version_id uuid, p_dst_estimate_id uuid, p_version_no int) returns uuid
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
                                        tax_bp, cable_waste_bp, tax_labour, default_labour_class_id)
    select p_dst_estimate_id, p_version_no, material_markup_bp, labour_markup_bp, overhead_bp,
           tax_bp, cable_waste_bp, tax_labour, default_labour_class_id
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
                                     material_markup_bp, labour_markup_bp)
    select (v_lines->>id::text)::uuid, v_new, (v_sections->>section_id::text)::uuid, sort_order, item_id, assembly_id,
           -- a takeoff item belongs to its own estimate's drawings, so only a revision keeps the link
           case when v_same_estimate then takeoff_item_id end,
           description, unit, measure, quantity, run_count, drop_per_run, waste_bp,
           unit_cost_cents, labour_hours_per_unit, labour_class_id, labour_rate_cents,
           material_markup_bp, labour_markup_bp
    from public.estimate_lines where version_id = p_src_version_id;

  insert into public.estimate_line_components (line_id, item_id, description, unit, quantity_per, unit_cost_cents,
                                               labour_hours_per_unit, labour_class_id, sort_order)
    select (v_lines->>c.line_id::text)::uuid, c.item_id, c.description, c.unit, c.quantity_per, c.unit_cost_cents,
           c.labour_hours_per_unit, c.labour_class_id, c.sort_order
    from public.estimate_line_components c join public.estimate_lines l on l.id = c.line_id
    where l.version_id = p_src_version_id;

  return v_new;
end $$;
revoke execute on function private.copy_version(uuid, uuid, int) from public, anon;
grant execute on function private.copy_version(uuid, uuid, int) to authenticated;

create function public.create_estimate(p_title text, p_customer_id uuid default null, p_property_id uuid default null,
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
                                          tax_bp, cable_waste_bp, tax_labour, default_labour_class_id)
      select v_estimate, 1, default_material_markup_bp, default_labour_markup_bp, default_overhead_bp,
             default_tax_bp, default_cable_waste_bp, default_tax_labour, default_labour_class_id
      from public.company_settings
    returning id into v_version;
    insert into public.estimate_labour_rates (version_id, labour_class_id, cost_rate_cents)
      select v_version, id, cost_rate_cents from public.labour_classes where is_active;
    insert into public.estimate_sections (version_id, name, sort_order) values (v_version, 'General', 1);
  end if;

  update public.estimates set current_version_id = v_version where id = v_estimate;
  return v_estimate;
end $$;

create function public.revise_estimate(p_estimate_id uuid) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  v_current public.estimate_versions;
  v_new uuid;
begin
  if not private.is_office() then raise exception 'office only' using errcode = '42501'; end if;
  select v.* into v_current from public.estimates e join public.estimate_versions v on v.id = e.current_version_id
    where e.id = p_estimate_id;
  if not found then raise exception 'estimate not found'; end if;
  if v_current.locked_at is null then raise exception 'current version is not locked'; end if;

  v_new := private.copy_version(v_current.id, p_estimate_id, v_current.version_no + 1);
  update public.estimates
    set current_version_id = v_new, status = 'draft', accepted_alternate_ids = '{}', accepted_at = null
    where id = p_estimate_id;
  return v_new;
end $$;

create function public.accept_estimate(p_estimate_id uuid, p_alternate_ids uuid[], p_value_cents bigint) returns void
language plpgsql security invoker set search_path = '' as $$
declare
  v_status public.estimate_status;
  v_version uuid;
begin
  if not private.is_office() then raise exception 'office only' using errcode = '42501'; end if;
  select status, current_version_id into v_status, v_version from public.estimates where id = p_estimate_id for update;
  if not found then raise exception 'estimate not found'; end if;
  if v_status = 'accepted' then raise exception 'estimate is already accepted'; end if;
  if v_version is null then raise exception 'estimate has no current version'; end if;
  if exists (select a from unnest(p_alternate_ids) a
             except select id from public.estimate_sections where version_id = v_version and is_alternate) then
    raise exception 'not an alternate section of the current version';
  end if;
  -- lock first: the estimates trigger only allows 'accepted' on a locked version. Revise is the only way on.
  update public.estimate_versions set locked_at = now() where id = v_version and locked_at is null;
  update public.estimates
    set status = 'accepted', accepted_at = now(), accepted_alternate_ids = p_alternate_ids, value_cents = p_value_cents
    where id = p_estimate_id;
end $$;

-- R11: the accepted state on the estimate row is part of the baseline.
create function private.guard_estimate_update() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if new.is_template <> old.is_template
     or (old.estimate_number is not null and new.estimate_number is distinct from old.estimate_number) then
    raise exception 'is_template and estimate_number cannot change';
  end if;
  if new.status = 'accepted' and (new.accepted_at is null or not exists (
      select 1 from public.estimate_versions where id = new.current_version_id and locked_at is not null)) then
    raise exception 'an accepted estimate needs a locked current version and accepted_at';
  end if;
  -- leaving 'accepted' is allowed (office can set any status); staying accepted freezes the acceptance
  if old.status = 'accepted' and new.status = 'accepted'
     and (new.accepted_alternate_ids is distinct from old.accepted_alternate_ids
          or new.value_cents is distinct from old.value_cents
          or new.current_version_id is distinct from old.current_version_id
          or new.accepted_at is distinct from old.accepted_at) then
    raise exception 'an accepted estimate cannot change its acceptance';
  end if;
  return new;
end $$;
revoke execute on function private.guard_estimate_update() from public, anon;
create trigger estimates_guard before update on public.estimates
  for each row execute function private.guard_estimate_update();

-- The caller builds the rows (ids included) so the ids on screen are the ids in the database.
create function public.add_assembly_line(p_line jsonb, p_components jsonb) returns void
language plpgsql security invoker set search_path = '' as $$
begin
  if not private.is_office() then raise exception 'office only' using errcode = '42501'; end if;
  insert into public.estimate_lines select * from jsonb_populate_record(null::public.estimate_lines, p_line);
  insert into public.estimate_line_components
    select * from jsonb_populate_recordset(null::public.estimate_line_components, p_components);
end $$;

revoke execute on function public.create_estimate(text, uuid, uuid, uuid, boolean), public.revise_estimate(uuid),
  public.accept_estimate(uuid, uuid[], bigint), public.add_assembly_line(jsonb, jsonb) from public, anon;
grant execute on function public.create_estimate(text, uuid, uuid, uuid, boolean), public.revise_estimate(uuid),
  public.accept_estimate(uuid, uuid[], bigint), public.add_assembly_line(jsonb, jsonb) to authenticated;
