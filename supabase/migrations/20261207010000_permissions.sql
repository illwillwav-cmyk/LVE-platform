-- Permissions, phase 1 migration A (docs/superpowers/specs/2026-12-07-lve-settings-permissions-design.md, section 4.1).
-- Roles with a fixed base (profiles.role, the app a person lives in), a checklist of permissions per role and a per-person
-- Allow/Deny. No existing policy changes here: profiles.role stays the column every existing gate reads.
-- One owner decision changes behaviour: only the office people who exist when this runs get "Manage people" (Allow
-- overrides below); the Office role holds every other permission. Role and people changes go through audited RPCs only.

create type public.permission as enum (
  'people.manage', 'settings.edit', 'money.costs', 'money.labor', 'money.sell',
  'purchasing.requests', 'purchasing.po', 'purchasing.receive');

-- Which bases may ever hold a permission, and what it needs (one level: a requirement requires nothing itself).
create table private.permission_rules (
  perm public.permission primary key,
  bases public.user_role[] not null,
  requires public.permission[] not null default '{}'
);
revoke all on private.permission_rules from public, anon, authenticated;
insert into private.permission_rules (perm, bases, requires) values
  ('people.manage',       '{office}',            '{}'),
  ('settings.edit',       '{office}',            '{}'),
  ('money.costs',         '{office,supervisor}', '{}'),
  ('money.labor',         '{office}',            '{}'),
  ('money.sell',          '{office}',            '{}'),
  ('purchasing.requests', '{office,supervisor}', '{}'),
  ('purchasing.po',       '{office}',            '{money.costs}'),
  ('purchasing.receive',  '{office,supervisor}', '{}');

create table public.roles (
  id uuid primary key default gen_random_uuid(),
  name text not null check (name = btrim(name) and length(name) between 1 and 40),
  base public.user_role not null,
  built_in boolean not null default false,
  created_at timestamptz not null default now()
);
create unique index roles_name_key on public.roles (lower(name));
create unique index roles_one_built_in_per_base on public.roles (base) where built_in;
insert into public.roles (name, base, built_in) values ('Office', 'office', true), ('Supervisor', 'supervisor', true), ('Tech', 'tech', true);

create table public.role_permissions (
  role_id uuid not null references public.roles on delete cascade,
  perm public.permission not null,
  primary key (role_id, perm)
);
create table public.person_permissions (
  user_id uuid not null references public.profiles on delete cascade,
  perm public.permission not null,
  allowed boolean not null,
  primary key (user_id, perm)
);

-- A permission the role's or person's base can't hold is refused, whoever writes it (the tech wall, section 3.3).
create function private.check_perm_base() returns trigger language plpgsql set search_path = '' as $$
declare b public.user_role;
begin
  if tg_table_name = 'role_permissions' then
    select base into b from public.roles where id = new.role_id;
  else
    select role into b from public.profiles where id = new.user_id;
  end if;
  if not exists (select 1 from private.permission_rules r where r.perm = new.perm and b = any (r.bases)) then
    raise exception '%', case when b = 'tech' then 'Tech roles never get this permission (tech wall)'
                              when new.perm::text like 'money.%' then 'Field roles can''t see labor or sell prices'
                              else 'Field roles can''t have this permission' end
      using errcode = '42501';
  end if;
  return new;
end $$;
revoke execute on function private.check_perm_base() from public, anon, authenticated;
create trigger role_permissions_base before insert or update on public.role_permissions
  for each row execute function private.check_perm_base();
create trigger person_permissions_base before insert or update on public.person_permissions
  for each row execute function private.check_perm_base();

-- Defaults = today's behaviour, except "Manage people" (only the office people present at setup, seeded below).
insert into public.role_permissions (role_id, perm)
select r.id, p.perm from public.roles r
join (values ('office'::public.user_role, 'settings.edit'::public.permission), ('office', 'money.costs'), ('office', 'money.labor'),
             ('office', 'money.sell'), ('office', 'purchasing.requests'), ('office', 'purchasing.po'), ('office', 'purchasing.receive'),
             ('supervisor', 'money.costs'), ('supervisor', 'purchasing.receive')) p(base, perm) on p.base = r.base
where r.built_in;

-- profiles.role_id: the person's role; profiles.role (the base) follows it. Left nullable on purpose: a fixture written
-- with triggers off (session_replication_role = replica) has none, and the checks below then use the base's built-in role.
alter table public.profiles add column role_id uuid references public.roles;
update public.profiles p set role_id = r.id from public.roles r where r.built_in and r.base = p.role;

create function private.sync_profile_base() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.role_id is not null and (tg_op = 'INSERT' or new.role_id is distinct from old.role_id) then
    select base into strict new.role from public.roles where id = new.role_id;
  elsif tg_op = 'INSERT' or new.role is distinct from old.role or new.role_id is null then
    -- only the base was given (addPerson before this, the e2e seed, fixtures, the service role): its built-in role
    select id into strict new.role_id from public.roles where built_in and base = new.role;
  end if;
  return new;
end $$;
revoke execute on function private.sync_profile_base() from public, anon, authenticated;
create trigger profiles_sync_base before insert or update on public.profiles
  for each row execute function private.sync_profile_base();

-- The hole from section 1: any office user could change any column of any profile (make a tech office). Now the
-- browser may change a name only; role, base and new people go through the RPCs below (or the service role).
revoke insert, update, delete on public.profiles from authenticated;
grant update (full_name) on public.profiles to authenticated;

-- Append-only record of every role, permission and access change made in LVE.
create table public.settings_audit (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default clock_timestamp(),
  area text not null check (area in ('role', 'role_permission', 'person_role', 'person_permission', 'access', 'name', 'field_rules', 'alerts')),
  actor_id uuid references public.profiles,
  actor_name text not null default '',
  role_id uuid,
  user_id uuid,
  perm public.permission,
  old jsonb,
  new jsonb
);
create index settings_audit_created on public.settings_audit (created_at desc);
create index settings_audit_user on public.settings_audit (user_id, created_at desc) where user_id is not null;
create index settings_audit_role on public.settings_audit (role_id, created_at desc) where role_id is not null;
create function private.settings_audit_append_only() returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'the settings history cannot be changed or deleted' using errcode = '42501';
end $$;
revoke execute on function private.settings_audit_append_only() from public, anon, authenticated;
create trigger settings_audit_no_change before update or delete on public.settings_audit
  for each row execute function private.settings_audit_append_only();
create trigger settings_audit_no_truncate before truncate on public.settings_audit
  for each statement execute function private.settings_audit_append_only();

-- The checks. All three return false, never null, and false for a removed login, so a policy built on them fails closed.
-- A person whose role_id is missing or doesn't match their base follows their base's built-in role.
create function private.has_perm(p_user uuid, p_perm public.permission) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select (p.role = any (r.bases)) and coalesce(o.allowed, rp.perm is not null)
    from public.profiles p
    join auth.users u on u.id = p.id and (u.banned_until is null or u.banned_until <= now())
    join private.permission_rules r on r.perm = p_perm
    left join public.roles own on own.id = p.role_id and own.base = p.role
    left join public.roles bi on bi.built_in and bi.base = p.role
    left join public.person_permissions o on o.user_id = p.id and o.perm = p_perm
    left join public.role_permissions rp on rp.role_id = coalesce(own.id, bi.id) and rp.perm = p_perm
    where p.id = p_user), false)
$$;
create function private.can_for(p_user uuid, p_perm public.permission) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.has_perm(p_user, p_perm)
     and not exists (select 1 from private.permission_rules r, unnest(r.requires) q
                     where r.perm = p_perm and not private.has_perm(p_user, q))
$$;
create function private.can(p_perm public.permission) returns boolean
language sql stable security definer set search_path = '' as $$ select private.can_for(auth.uid(), p_perm) $$;
revoke execute on function private.has_perm(uuid, public.permission), private.can_for(uuid, public.permission),
  private.can(public.permission) from public, anon, authenticated;
grant execute on function private.can(public.permission) to authenticated;
-- The service role (scripts, the push sender) writes overrides, so its trigger reads the rules; it may ask has_perm too.
grant usage on schema private to service_role;
grant select on private.permission_rules to service_role;
grant execute on function private.has_perm(uuid, public.permission), private.can_for(uuid, public.permission) to service_role;

-- New tables: read only for the browser; every write is an RPC below.
alter table public.roles enable row level security;
alter table public.role_permissions enable row level security;
alter table public.person_permissions enable row level security;
alter table public.settings_audit enable row level security;
revoke all on public.roles, public.role_permissions, public.person_permissions, public.settings_audit from public, anon, authenticated;
grant select on public.roles, public.role_permissions, public.person_permissions, public.settings_audit to authenticated;
grant all on public.roles, public.role_permissions, public.person_permissions to service_role;
grant select, insert on public.settings_audit to service_role;
create policy roles_select on public.roles for select to authenticated
  using (private.is_office() or id = (select role_id from public.profiles where id = auth.uid()));
create policy role_permissions_select on public.role_permissions for select to authenticated
  using (private.is_office() and (select private.can('people.manage')));
create policy person_permissions_select on public.person_permissions for select to authenticated
  using (private.is_office() and (select private.can('people.manage')));
create policy settings_audit_select on public.settings_audit for select to authenticated
  using (private.is_office() and (select private.can('people.manage')));

-- Read RPCs
create function public.my_permissions() returns public.permission[]
language sql stable security invoker set search_path = '' as $$
  select coalesce(array_agg(p order by p), '{}') from unnest(enum_range(null::public.permission)) p where private.can(p)
$$;
-- View as needs the viewed person's set; anyone else gets only their own.
create function public.effective_permissions(p_user uuid) returns public.permission[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(p order by p), '{}') from unnest(enum_range(null::public.permission)) p
  where (p_user = auth.uid() or private.is_office()) and private.can_for(p_user, p)
$$;

-- Write helpers (invoker: they run inside the definer RPCs below)
-- Every write RPC starts here. The constant transaction lock makes them run one at a time, so two admins can't each pass
-- the lockout guard while removing the other's "Manage people".
create function private.assert_manager() returns void language plpgsql set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('lve.permissions', 0));
  if not private.can('people.manage') then
    raise exception 'Only people who can manage people can change this' using errcode = '42501';
  end if;
end $$;
-- The lockout guard: at least one active person can still manage people (p_leaving is about to lose their login).
create function private.assert_someone_manages(p_leaving uuid default null) returns void language plpgsql set search_path = '' as $$
begin
  if not exists (select 1 from public.profiles p where p.id is distinct from p_leaving and private.has_perm(p.id, 'people.manage')) then
    raise exception 'Someone must still be able to manage people' using errcode = '23514';
  end if;
end $$;
create function private.audit(p_area text, p_role uuid, p_user uuid, p_perm public.permission, p_old jsonb, p_new jsonb)
returns void language sql set search_path = '' as $$
  insert into public.settings_audit (area, actor_id, actor_name, role_id, user_id, perm, old, new)
  select p_area, auth.uid(), coalesce((select full_name from public.profiles where id = auth.uid()), ''), p_role, p_user, p_perm, p_old, p_new
$$;
create function private.role_json(p_role uuid) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('role_id', id, 'name', name, 'base', base) from public.roles where id = p_role
$$;
revoke execute on function private.assert_manager(), private.assert_someone_manages(uuid),
  private.audit(text, uuid, uuid, public.permission, jsonb, jsonb), private.role_json(uuid) from public, anon, authenticated;

-- Create (p_id null) or rename a role. Base and built-in never change; a new role may start from another's checklist.
create function public.save_role(p_id uuid default null, p_name text default null, p_base public.user_role default null, p_copy_from uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_old jsonb; v_name text := btrim(coalesce(p_name, ''));
begin
  perform private.assert_manager();
  if v_name = '' or length(v_name) > 40 then raise exception 'Give the role a name of 1 to 40 characters' using errcode = '22023'; end if;
  begin
    if p_id is null then
      if p_base is null then raise exception 'Pick the app for the new role' using errcode = '22023'; end if;
      insert into public.roles (name, base) values (v_name, p_base) returning id into v_id;
      perform private.audit('role', v_id, null, null, null, private.role_json(v_id));
      if p_copy_from is not null then
        insert into public.role_permissions (role_id, perm)
        select v_id, rp.perm from public.role_permissions rp join private.permission_rules r on r.perm = rp.perm
        where rp.role_id = p_copy_from and p_base = any (r.bases);
        perform private.audit('role_permission', v_id, null, rp.perm, jsonb_build_object('on', false), jsonb_build_object('on', true))
        from public.role_permissions rp where rp.role_id = v_id;
      end if;
    else
      v_old := private.role_json(p_id);
      if v_old is null then raise exception 'That role no longer exists' using errcode = 'P0002'; end if;
      if p_base is not null and p_base::text <> v_old->>'base' then
        raise exception 'A role''s app can''t change. Make a new role instead.' using errcode = '22023';
      end if;
      update public.roles set name = v_name where id = p_id;
      v_id := p_id;
      if v_old->>'name' <> v_name then perform private.audit('role', v_id, null, null, v_old, private.role_json(v_id)); end if;
    end if;
  exception when unique_violation then
    raise exception 'There is already a role named %', v_name using errcode = '23505';
  end;
  perform private.assert_someone_manages();
  return v_id;
end $$;

create function public.delete_role(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare v_role public.roles; v_people int;
begin
  perform private.assert_manager();
  select * into v_role from public.roles where id = p_id;
  if not found then raise exception 'That role no longer exists' using errcode = 'P0002'; end if;
  if v_role.built_in then raise exception 'Office, Supervisor and Tech can''t be deleted' using errcode = '22023'; end if;
  select count(*) into v_people from public.profiles where role_id = p_id;
  if v_people > 0 then
    raise exception 'Move its % % first', v_people, case when v_people = 1 then 'person' else 'people' end using errcode = '22023';
  end if;
  perform private.audit('role', p_id, null, null,
    private.role_json(p_id) || jsonb_build_object('perms', (select coalesce(jsonb_agg(perm order by perm), '[]') from public.role_permissions where role_id = p_id)),
    null);
  delete from public.roles where id = p_id;
  perform private.assert_someone_manages();
end $$;

-- Replaces a role's whole checklist in one save.
create function public.set_role_permissions(p_role uuid, p_perms public.permission[]) returns void
language plpgsql security definer set search_path = '' as $$
declare v_new public.permission[] := (select coalesce(array_agg(distinct x), '{}') from unnest(coalesce(p_perms, '{}')) x); v_missing text;
begin
  perform private.assert_manager();
  if not exists (select 1 from public.roles where id = p_role) then raise exception 'That role no longer exists' using errcode = 'P0002'; end if;
  select format('%s needs %s', r.perm, q) into v_missing
  from private.permission_rules r, unnest(r.requires) q where r.perm = any (v_new) and not q = any (v_new) limit 1;
  if v_missing is not null then raise exception '%', v_missing using errcode = '22023'; end if;
  perform private.audit('role_permission', p_role, null, rp.perm, jsonb_build_object('on', true), jsonb_build_object('on', false))
  from public.role_permissions rp where rp.role_id = p_role and not rp.perm = any (v_new);
  delete from public.role_permissions where role_id = p_role and not perm = any (v_new);
  perform private.audit('role_permission', p_role, null, x, jsonb_build_object('on', false), jsonb_build_object('on', true))
  from unnest(v_new) x where not exists (select 1 from public.role_permissions where role_id = p_role and perm = x);
  insert into public.role_permissions (role_id, perm) select p_role, x from unnest(v_new) x on conflict do nothing;
  perform private.assert_someone_manages();
end $$;

-- Replaces a person's overrides. Not on yourself.
create function public.set_person_permissions(p_user uuid, p_allow public.permission[], p_deny public.permission[]) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.assert_manager();
  if p_user = auth.uid() then raise exception 'Ask another admin to change your own permissions' using errcode = '42501'; end if;
  if not exists (select 1 from public.profiles where id = p_user) then raise exception 'That person no longer exists' using errcode = 'P0002'; end if;
  if coalesce(p_allow, '{}') && coalesce(p_deny, '{}') then raise exception 'A permission can''t be both allowed and denied' using errcode = '22023'; end if;
  perform private.audit('person_permission', null, p_user, coalesce(o.perm, n.perm),
    case when o.perm is null then null else jsonb_build_object('allowed', o.allowed) end,
    case when n.perm is null then null else jsonb_build_object('allowed', n.allowed) end)
  from (select perm, allowed from public.person_permissions where user_id = p_user) o
  full join (select distinct x as perm, true as allowed from unnest(coalesce(p_allow, '{}')) x
             union select distinct x, false from unnest(coalesce(p_deny, '{}')) x) n on n.perm = o.perm
  where o.allowed is distinct from n.allowed;
  delete from public.person_permissions where user_id = p_user;
  insert into public.person_permissions (user_id, perm, allowed)
  select distinct p_user, x, true from unnest(coalesce(p_allow, '{}')) x
  union select distinct p_user, x, false from unnest(coalesce(p_deny, '{}')) x;
  perform private.assert_someone_manages();
end $$;

-- Moves a person to another role (the trigger sets the base). Overrides the new base can't hold are deleted, never
-- kept dormant. Not on yourself.
create function public.set_person_role(p_user uuid, p_role uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_old uuid; v_base public.user_role;
begin
  perform private.assert_manager();
  if p_user = auth.uid() then raise exception 'Ask another admin to change your role' using errcode = '42501'; end if;
  select role_id into v_old from public.profiles where id = p_user;
  if not found then raise exception 'That person no longer exists' using errcode = 'P0002'; end if;
  select base into v_base from public.roles where id = p_role;
  if not found then raise exception 'That role no longer exists' using errcode = 'P0002'; end if;
  if v_old is not distinct from p_role then return; end if;
  perform private.audit('person_permission', null, p_user, o.perm, jsonb_build_object('allowed', o.allowed), null)
  from public.person_permissions o join private.permission_rules r on r.perm = o.perm
  where o.user_id = p_user and not v_base = any (r.bases);
  delete from public.person_permissions o using private.permission_rules r
  where o.user_id = p_user and r.perm = o.perm and not v_base = any (r.bases);
  update public.profiles set role_id = p_role where id = p_user;
  perform private.audit('person_role', null, p_user, null, private.role_json(v_old), private.role_json(p_role));
  perform private.assert_someone_manages();
end $$;

-- addPerson makes the login with the secret key, then calls this as the signed-in user so the history names them.
create function public.add_person_profile(p_id uuid, p_name text, p_role uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_name text := btrim(coalesce(p_name, ''));
begin
  perform private.assert_manager();
  if v_name = '' then raise exception 'Give the person a name' using errcode = '22023'; end if;
  if not exists (select 1 from auth.users where id = p_id) then raise exception 'That login does not exist' using errcode = 'P0002'; end if;
  if not exists (select 1 from public.roles where id = p_role) then raise exception 'That role no longer exists' using errcode = 'P0002'; end if;
  insert into public.profiles (id, full_name, role_id) values (p_id, v_name, p_role);
  perform private.audit('person_role', null, p_id, null, null, private.role_json(p_role));
  perform private.assert_someone_manages();
end $$;

-- setAccess calls this twice: p_check_only before the ban or restore (a refusal stops it), then after it succeeds to
-- record it. The second call checks the lockout guard again with the ban in place; the app undoes the ban if it fails
-- (two admins removing each other at once).
create function public.record_access_change(p_user uuid, p_removed boolean, p_check_only boolean default false) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.assert_manager();
  if p_user = auth.uid() then raise exception 'You cannot remove your own access' using errcode = '42501'; end if;
  if not exists (select 1 from public.profiles where id = p_user) then raise exception 'That person no longer exists' using errcode = 'P0002'; end if;
  if not p_check_only then
    perform private.audit('access', null, p_user, null, jsonb_build_object('removed', not p_removed), jsonb_build_object('removed', p_removed));
  end if;
  perform private.assert_someone_manages(case when p_removed then p_user end);
end $$;

-- Reset password and Remove Face ID devices (done with the secret key after the app's own check) go into the history too.
create function public.record_access_event(p_user uuid, p_event text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.assert_manager();
  if p_event not in ('password_reset', 'devices_removed') then raise exception 'Not an access event: %', p_event using errcode = '22023'; end if;
  if p_user = auth.uid() then raise exception 'Ask another admin to do this for you' using errcode = '42501'; end if;
  if not exists (select 1 from public.profiles where id = p_user) then raise exception 'That person no longer exists' using errcode = 'P0002'; end if;
  perform private.audit('access', null, p_user, null, null, jsonb_build_object('event', p_event));
end $$;

-- Names: a person's own name (office, as before), anyone's with Manage people; a rename of someone else is recorded.
drop policy profiles_update on public.profiles;
create policy profiles_update on public.profiles for update to authenticated
  using ((private.is_office() and id = auth.uid()) or (private.is_office() and (select private.can('people.manage'))))
  with check ((private.is_office() and id = auth.uid()) or (private.is_office() and (select private.can('people.manage'))));
create function private.audit_profile_name() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null and auth.uid() <> new.id then
    perform private.audit('name', null, new.id, null, jsonb_build_object('full_name', old.full_name), jsonb_build_object('full_name', new.full_name));
  end if;
  return new;
end $$;
revoke execute on function private.audit_profile_name() from public, anon, authenticated;
create trigger profiles_audit_name after update of full_name on public.profiles
  for each row when (old.full_name is distinct from new.full_name) execute function private.audit_profile_name();

revoke execute on function public.my_permissions(), public.effective_permissions(uuid),
  public.save_role(uuid, text, public.user_role, uuid), public.delete_role(uuid),
  public.set_role_permissions(uuid, public.permission[]), public.set_person_permissions(uuid, public.permission[], public.permission[]),
  public.set_person_role(uuid, uuid), public.add_person_profile(uuid, text, uuid), public.record_access_change(uuid, boolean, boolean),
  public.record_access_event(uuid, text)
  from public, anon;
grant execute on function public.my_permissions(), public.effective_permissions(uuid),
  public.save_role(uuid, text, public.user_role, uuid), public.delete_role(uuid),
  public.set_role_permissions(uuid, public.permission[]), public.set_person_permissions(uuid, public.permission[], public.permission[]),
  public.set_person_role(uuid, uuid), public.add_person_profile(uuid, text, uuid), public.record_access_change(uuid, boolean, boolean),
  public.record_access_event(uuid, text)
  to authenticated;

-- "Manage people" for every office person who exists when this runs (later office people get it from Settings).
-- A fresh database has no one yet; the dev seed script gives its office login the same.
insert into public.person_permissions (user_id, perm, allowed)
select id, 'people.manage', true from public.profiles
where role = 'office';
insert into public.settings_audit (area, actor_name, user_id, perm, old, new)
select 'person_permission', 'LVE setup', user_id, perm, null, jsonb_build_object('allowed', true)
from public.person_permissions where perm = 'people.manage';
