-- Slice 7: the device registry. Every installed device at a site, its connection details and its history.
-- Tech tables: no money column, ever. Rights live in RLS and two security-invoker triggers; no new definer function.
create type public.device_status as enum ('active','replaced','removed');
create type public.device_event_kind as enum ('serviced','config_changed','rma_sent','rma_back','replaced','removed','note');

alter table public.items add column warranty_months int null check (warranty_months between 0 and 240);

-- Expected devices from the prints (or nothing, and the material list is the fallback). Office writes, crew reads.
create table public.device_slots (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  job_id uuid not null references public.jobs on delete cascade,
  job_material_id uuid null,
  foreign key (job_material_id, job_id) references public.job_materials (id, job_id) on delete set null (job_material_id),
  device_type public.device_type not null,
  label text not null default '',
  location text not null default '',
  sort_order int not null default 0,
  unique (id, job_id)
);
create index device_slots_job_id_idx on public.device_slots (job_id);

create table public.devices (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  property_id uuid not null references public.properties,
  job_id uuid null references public.jobs,   -- the installing job; null for a device the office adds by hand
  job_material_id uuid null,
  foreign key (job_material_id, job_id) references public.job_materials (id, job_id) on delete set null (job_material_id),
  slot_id uuid null,
  foreign key (slot_id, job_id) references public.device_slots (id, job_id) on delete set null (slot_id),
  item_id uuid null references public.items,
  device_type public.device_type null,
  label text not null default '',
  location text not null check (btrim(location) <> ''),
  manufacturer text not null default '',
  model text not null default '',
  serial text not null default '',
  mac macaddr null,
  ip inet null,   -- may carry the subnet, 10.0.20.31/24
  firmware text not null default '',
  -- connection
  closet text not null default '',
  switch_id uuid null,
  switch_port text not null default '',
  patch_panel text not null default '',
  panel_port text not null default '',
  cable_id text not null default '',
  vlan smallint null check (vlan between 1 and 4094),
  hostname text not null default '',
  gateway inet null,
  poe boolean null,
  -- camera
  nvr_id uuid null,
  nvr_channel smallint null check (nvr_channel between 1 and 512),
  mount_height text not null default '',
  lens text not null default '',
  -- card reader
  door text not null default '',
  controller_id uuid null,
  reader_port text not null default '',
  config_notes text not null default '',
  login_ref text not null default '',   -- where the login is kept, never the password
  notes text not null default '',
  installed_on date not null default (now() at time zone 'America/Phoenix')::date,
  installed_by uuid not null default auth.uid() references public.profiles,
  status public.device_status not null default 'active',
  -- set null, not the plan's plain reference: otherwise the office could never delete a device another one replaced
  replaces_id uuid null references public.devices on delete set null,
  warranty_ends date null,
  unique (id, property_id),
  -- a switch, NVR or controller is always at the same site; deleting it clears the link, not the device
  foreign key (switch_id, property_id) references public.devices (id, property_id) on delete set null (switch_id),
  foreign key (nvr_id, property_id) references public.devices (id, property_id) on delete set null (nvr_id),
  foreign key (controller_id, property_id) references public.devices (id, property_id) on delete set null (controller_id)
);
create index devices_property_id_idx on public.devices (property_id);
create index devices_job_id_idx on public.devices (job_id);
create index devices_switch_id_idx on public.devices (switch_id);
create unique index devices_serial_active_key on public.devices (upper(regexp_replace(serial, '\s', '', 'g')))
  where serial <> '' and status = 'active';
create unique index devices_mac_active_key on public.devices (mac) where mac is not null and status = 'active';
create unique index devices_slot_active_key on public.devices (slot_id) where slot_id is not null and status = 'active';

-- The type of what a link points at. The site match is the foreign key's job; a device the caller can't read is
-- left to the foreign key too.
create function private.check_device_links() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if new.switch_id is not null and (new.switch_id = new.id or exists (select 1 from public.devices
       where id = new.switch_id and device_type is distinct from 'poe_switch')) then
    raise exception 'that switch is not a PoE switch' using errcode = '23514';
  end if;
  if new.nvr_id is not null and (new.nvr_id = new.id or exists (select 1 from public.devices
       where id = new.nvr_id and device_type is distinct from 'nvr')) then
    raise exception 'that NVR is not an NVR' using errcode = '23514';
  end if;
  if new.controller_id is not null and (new.controller_id = new.id or exists (select 1 from public.devices
       where id = new.controller_id and device_type is distinct from 'access_controller')) then
    raise exception 'that controller is not an access controller' using errcode = '23514';
  end if;
  return new;
end $$;
revoke execute on function private.check_device_links() from public, anon;
create trigger devices_links before insert or update of switch_id, nvr_id, controller_id on public.devices
  for each row execute function private.check_device_links();

-- A tech edits the descriptive and connection fields only; site, job, installer, status, warranty and "replaces" are the office's.
create function private.guard_device_update() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare
  v_tech text[] := array['device_type','manufacturer','model','label','location','serial','mac','ip','firmware','config_notes','login_ref','notes',
    'job_material_id','slot_id','closet','switch_id','switch_port','patch_panel','panel_port','cable_id','vlan',
    'hostname','gateway','poe','nvr_id','nvr_channel','mount_height','lens','door','controller_id','reader_port'];
begin
  if private.is_office() then
    return new;
  end if;
  if to_jsonb(new) - v_tech is distinct from to_jsonb(old) - v_tech then
    raise exception 'only the office changes this' using errcode = '42501';
  end if;
  return new;
end $$;
revoke execute on function private.guard_device_update() from public, anon;
create trigger devices_guard before update on public.devices
  for each row execute function private.guard_device_update();

-- A tech's install date and history date are today: only the office backdates.
create function private.stamp_device_today() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if not private.is_office() then
    if tg_table_name = 'devices' then
      new.installed_on := (now() at time zone 'America/Phoenix')::date;
    else
      new.happened_on := (now() at time zone 'America/Phoenix')::date;
    end if;
    new.created_at := now();
  end if;
  return new;
end $$;
revoke execute on function private.stamp_device_today() from public, anon;
create trigger devices_today before insert on public.devices
  for each row execute function private.stamp_device_today();

-- Append-only history. The device row itself is the "Installed" entry.
create table public.device_events (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  device_id uuid not null references public.devices on delete cascade,
  job_id uuid null references public.jobs,
  kind public.device_event_kind not null,
  happened_on date not null default (now() at time zone 'America/Phoenix')::date,
  body text not null default '',
  author_id uuid not null default auth.uid() references public.profiles,
  author_name text not null default ''
);
create index device_events_device_id_idx on public.device_events (device_id);
create trigger device_events_stamp before insert on public.device_events
  for each row execute function private.stamp_author();
create trigger device_events_today before insert on public.device_events
  for each row execute function private.stamp_device_today();

-- A device's photos and config files are site files; the key keeps the device at the file's site.
alter table public.site_files add column device_id uuid null,
  add foreign key (device_id, property_id) references public.devices (id, property_id) on delete set null (device_id);
create index site_files_device_id_idx on public.site_files (device_id);

revoke all on public.devices, public.device_events, public.device_slots from anon, authenticated;
grant select, insert, update, delete on public.devices, public.device_slots to authenticated;
grant select, insert, delete on public.device_events to authenticated;

alter table public.devices enable row level security;
alter table public.device_events enable row level security;
alter table public.device_slots enable row level security;

create policy devices_select on public.devices for select to authenticated
  using (private.is_office() or private.can_see_site(property_id));
-- jobs is read under the caller's RLS, so "on the job, or a supervisor" is decided by jobs_select
create policy devices_insert on public.devices for insert to authenticated with check (
  private.is_office()
  or (installed_by = auth.uid() and status = 'active' and replaces_id is null and warranty_ends is null
      and exists (select 1 from public.jobs j where j.id = job_id and j.status = 'active' and j.property_id = devices.property_id)));
create policy devices_update on public.devices for update to authenticated
  using (private.is_office()
         or exists (select 1 from public.jobs j where j.id = job_id and j.status = 'active' and j.property_id = devices.property_id))
  with check (private.is_office()
         or exists (select 1 from public.jobs j where j.id = job_id and j.status = 'active' and j.property_id = devices.property_id));
create policy devices_delete on public.devices for delete to authenticated using (private.is_office());

create policy device_slots_select on public.device_slots for select to authenticated
  using (private.is_office() or private.can_see_job(job_id));
create policy device_slots_insert on public.device_slots for insert to authenticated with check (private.is_office());
create policy device_slots_update on public.device_slots for update to authenticated
  using (private.is_office()) with check (private.is_office());
create policy device_slots_delete on public.device_slots for delete to authenticated using (private.is_office());

create policy device_events_select on public.device_events for select to authenticated
  using (private.is_office() or exists (select 1 from public.devices d where d.id = device_id));
create policy device_events_insert on public.device_events for insert to authenticated with check (
  private.is_office()
  or (kind in ('serviced','config_changed','note') and job_id is not null
      and exists (select 1 from public.devices d
                  join public.jobs j on j.id = device_events.job_id and j.status = 'active' and j.property_id = d.property_id
                  where d.id = device_id)));
create policy device_events_delete on public.device_events for delete to authenticated using (private.is_office());
