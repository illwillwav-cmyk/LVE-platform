-- Credential vault (spec docs/superpowers/specs/2026-12-01-lve-credential-vault-design.md).
-- Passwords and notes are encrypted in the server route (AES-256-GCM, key only in the host's environment); this
-- database holds ciphertext, nonce and key id, never the key or a plaintext secret. Every table here has RLS on and
-- NO client policy or grant: only the server routes (service role) read or write them. The office reads the activity
-- log through two security-definer functions that return no ciphertext.

-- Passkeys (WebAuthn) a person registered for the vault's extra check. The office can remove them (lost phone).
create table public.webauthn_credentials (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles on delete cascade,
  credential_id text not null unique check (length(credential_id) between 16 and 1400),
  public_key bytea not null,
  counter bigint not null default 0 check (counter >= 0),
  transports text[] not null default '{}',
  device_name text not null default '' check (length(device_name) <= 100),
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);
create index webauthn_credentials_user_id_idx on public.webauthn_credentials (user_id);

create table public.site_credentials (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties,
  device_id uuid null,
  kind text not null check (kind in ('camera', 'access', 'intercom', 'network', 'portal', 'alarm', 'other')),
  name text not null check (btrim(name) <> '' and length(name) <= 200),
  username text not null default '' check (length(username) <= 200),
  url text not null default '' check (length(url) <= 500),
  secret_ciphertext bytea not null,
  secret_nonce bytea not null check (length(secret_nonce) = 12),
  notes_ciphertext bytea null,
  notes_nonce bytea null check (length(notes_nonce) = 12),
  key_id text not null check (key_id <> '' and length(key_id) <= 40),
  created_by uuid not null references public.profiles,
  created_at timestamptz not null default now(),
  updated_by uuid not null references public.profiles,
  updated_at timestamptz not null default now(),
  deleted_at timestamptz null,
  constraint site_credentials_notes_pair check ((notes_ciphertext is null) = (notes_nonce is null)),
  foreign key (device_id, property_id) references public.devices (id, property_id) on delete set null (device_id)
);
create index site_credentials_property_id_idx on public.site_credentials (property_id) where deleted_at is null;
create index site_credentials_device_id_idx on public.site_credentials (device_id);

-- The values a login had before each change, kept 90 days so a mistaken change can be undone.
create table public.site_credential_versions (
  id uuid primary key default gen_random_uuid(),
  credential_id uuid not null references public.site_credentials on delete cascade,
  username text not null default '',
  secret_ciphertext bytea not null,
  secret_nonce bytea not null,
  notes_ciphertext bytea null,
  notes_nonce bytea null,
  key_id text not null,
  changed_by uuid not null references public.profiles,
  changed_at timestamptz not null default now()
);
create index site_credential_versions_credential_idx on public.site_credential_versions (credential_id, changed_at desc);

create table public.credential_events (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  user_id uuid not null references public.profiles,
  action text not null check (action in ('reveal', 'copy', 'create', 'update', 'delete', 'move_from_note', 'dismiss_note',
    'mark_changed', 'device_added', 'device_removed', 'unlock', 'password_check', 'password_failed')),
  credential_id uuid null references public.site_credentials on delete set null,
  property_id uuid null references public.properties,
  passkey_id uuid null references public.webauthn_credentials on delete set null,
  device_name text not null default '' check (length(device_name) <= 100),
  method text null check (method in ('passkey', 'password')),
  about_user_id uuid null references public.profiles,
  ip text not null default '' check (length(ip) <= 100),
  user_agent text not null default '' check (length(user_agent) <= 500)
);
create index credential_events_user_at_idx on public.credential_events (user_id, at desc);
create index credential_events_credential_at_idx on public.credential_events (credential_id, at desc);
create index credential_events_property_at_idx on public.credential_events (property_id, at desc);
create index credential_events_at_idx on public.credential_events (at desc);

-- Office review of site and Jobber notes that look like they hold a password. body_mac is a keyed hash (key from the
-- vault key, computed in the server route) of the note as it stands after the decision, so a note that changes (or a
-- Jobber import that brings the old text back) is flagged again. An unkeyed hash would let anyone with a database copy
-- guess short codes. The original text is kept encrypted for 90 days in case a move was wrong.
create table public.vault_note_reviews (
  id uuid primary key default gen_random_uuid(),
  note_kind text not null check (note_kind in ('site', 'jobber')),
  note_id uuid not null,
  status text not null check (status in ('moved', 'dismissed')),
  body_mac text not null check (body_mac ~ '^[0-9a-f]{64}$'),
  original_ciphertext bytea null,
  original_nonce bytea null,
  key_id text null,
  credential_id uuid null references public.site_credentials on delete set null,
  reviewed_by uuid not null references public.profiles,
  reviewed_at timestamptz not null default now(),
  constraint vault_note_reviews_original_shape check (
    (original_ciphertext is null and original_nonce is null and key_id is null)
    or (original_ciphertext is not null and original_nonce is not null and key_id is not null))
);
create index vault_note_reviews_note_idx on public.vault_note_reviews (note_kind, note_id);

alter table public.webauthn_credentials enable row level security;
alter table public.site_credentials enable row level security;
alter table public.site_credential_versions enable row level security;
alter table public.credential_events enable row level security;
alter table public.vault_note_reviews enable row level security;
-- No policies on purpose: a signed-in browser can neither read nor write these, whatever its role.
revoke all on public.webauthn_credentials, public.site_credentials, public.site_credential_versions,
  public.credential_events, public.vault_note_reviews from public, anon, authenticated;
grant select, insert, update, delete on public.webauthn_credentials, public.site_credentials, public.site_credential_versions,
  public.credential_events, public.vault_note_reviews to service_role;

-- Who can reveal: everyone in LVE (the owner's choice), or the office plus crew on an active job at that site.
alter table public.company_settings add column vault_reveal_scope text not null default 'everyone'
  check (vault_reveal_scope in ('everyone', 'site_crew'));

-- Server route only (service role): save a login and its history and audit row in one transaction. The caller has
-- already checked the person, the unlock token and the site; the ciphertext was made in the route.
create function public.vault_save_login(
  p_id uuid, p_actor uuid, p_property uuid, p_device uuid, p_kind text, p_name text, p_username text, p_url text,
  p_secret bytea, p_secret_nonce bytea, p_notes bytea, p_notes_nonce bytea, p_key_id text,
  p_passkey uuid, p_method text, p_device_name text, p_ip text, p_user_agent text, p_action text default null
) returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  v_old public.site_credentials;
begin
  select * into v_old from public.site_credentials where id = p_id for update;
  if found then
    if v_old.deleted_at is not null then raise exception 'login was deleted' using errcode = 'P0002'; end if;
    if v_old.property_id <> p_property then raise exception 'login is at another site' using errcode = '22023'; end if;
    insert into public.site_credential_versions (credential_id, username, secret_ciphertext, secret_nonce, notes_ciphertext,
                                                 notes_nonce, key_id, changed_by)
      values (v_old.id, v_old.username, v_old.secret_ciphertext, v_old.secret_nonce, v_old.notes_ciphertext,
              v_old.notes_nonce, v_old.key_id, p_actor);
    update public.site_credentials set device_id = p_device, kind = p_kind, name = btrim(p_name), username = p_username,
      url = p_url, secret_ciphertext = p_secret, secret_nonce = p_secret_nonce, notes_ciphertext = p_notes,
      notes_nonce = p_notes_nonce, key_id = p_key_id, updated_by = p_actor, updated_at = now()
      where id = p_id;
  else
    insert into public.site_credentials (id, property_id, device_id, kind, name, username, url, secret_ciphertext, secret_nonce,
                                         notes_ciphertext, notes_nonce, key_id, created_by, updated_by)
      values (p_id, p_property, p_device, p_kind, btrim(p_name), p_username, p_url, p_secret, p_secret_nonce,
              p_notes, p_notes_nonce, p_key_id, p_actor, p_actor);
  end if;
  insert into public.credential_events (user_id, action, credential_id, property_id, passkey_id, device_name, method, ip, user_agent)
    values (p_actor, coalesce(p_action, case when v_old.id is null then 'create' else 'update' end), p_id, p_property,
            p_passkey, p_device_name, p_method, p_ip, p_user_agent);
  -- 90 days of history, then gone (and the original text of reviewed notes)
  delete from public.site_credential_versions where changed_at < now() - interval '90 days';
  update public.vault_note_reviews set original_ciphertext = null, original_nonce = null, key_id = null
    where original_ciphertext is not null and reviewed_at < now() - interval '90 days';
  return p_id;
end $$;
revoke all on function public.vault_save_login(uuid, uuid, uuid, uuid, text, text, text, text, bytea, bytea, bytea, bytea, text, uuid, text, text, text, text, text)
  from public, anon, authenticated;
grant execute on function public.vault_save_login(uuid, uuid, uuid, uuid, text, text, text, text, bytea, bytea, bytea, bytea, text, uuid, text, text, text, text, text)
  to service_role;

-- Server route only: Move to vault. Saves the login, takes the moved lines out of the note (a site note left empty is
-- removed: site_notes refuses a blank body), and keeps the original text encrypted. Refuses if the note changed since
-- the office looked at it.
create function public.vault_move_note(
  p_note_kind text, p_note_id uuid, p_old_body text, p_new_body text, p_body_mac text,
  p_original bytea, p_original_nonce bytea, p_original_key_id text,
  p_id uuid, p_actor uuid, p_property uuid, p_kind text, p_name text, p_username text, p_url text,
  p_secret bytea, p_secret_nonce bytea, p_notes bytea, p_notes_nonce bytea, p_key_id text,
  p_passkey uuid, p_method text, p_device_name text, p_ip text, p_user_agent text
) returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  v_body text;
begin
  if p_note_kind = 'site' then
    select body into v_body from public.site_notes where id = p_note_id for update;
  elsif p_note_kind = 'jobber' then
    select body into v_body from public.jobber_notes where id = p_note_id for update;
  else
    raise exception 'unknown note kind' using errcode = '22023';
  end if;
  if v_body is null then raise exception 'note not found' using errcode = 'P0002'; end if;
  if v_body is distinct from p_old_body then raise exception 'note changed' using errcode = '40001'; end if;
  perform public.vault_save_login(p_id, p_actor, p_property, null, p_kind, p_name, p_username, p_url, p_secret, p_secret_nonce,
    p_notes, p_notes_nonce, p_key_id, p_passkey, p_method, p_device_name, p_ip, p_user_agent, 'move_from_note');
  if p_note_kind = 'site' then
    if btrim(p_new_body) = '' then delete from public.site_notes where id = p_note_id;
    else update public.site_notes set body = p_new_body where id = p_note_id; end if;
  else
    update public.jobber_notes set body = p_new_body where id = p_note_id;
  end if;
  insert into public.vault_note_reviews (note_kind, note_id, status, body_mac, original_ciphertext, original_nonce, key_id,
                                         credential_id, reviewed_by)
    values (p_note_kind, p_note_id, 'moved', p_body_mac, p_original, p_original_nonce, p_original_key_id, p_id, p_actor);
  return p_id;
end $$;
revoke all on function public.vault_move_note(text, uuid, text, text, text, bytea, bytea, text, uuid, uuid, uuid, text, text, text, text, bytea, bytea, bytea, bytea, text, uuid, text, text, text, text)
  from public, anon, authenticated;
grant execute on function public.vault_move_note(text, uuid, text, text, text, bytea, bytea, text, uuid, uuid, uuid, text, text, text, text, bytea, bytea, bytea, bytea, text, uuid, text, text, text, text)
  to service_role;

-- The office's activity log: who did what to which login, when and from which device. No ciphertext, ever.
create function public.vault_events(p_property uuid default null, p_user uuid default null, p_limit int default 200)
returns table (at timestamptz, user_id uuid, user_name text, action text, credential_id uuid, login_name text,
               property_id uuid, site text, device_name text, method text, about_name text, ip text, user_agent text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_office() then raise exception 'only the office reads vault activity' using errcode = '42501'; end if;
  return query
    select e.at, e.user_id, coalesce(u.full_name, ''), e.action, e.credential_id, coalesce(c.name, ''), e.property_id,
           coalesce(nullif(p.name, ''), concat_ws(', ', nullif(p.street1, ''), nullif(p.city, '')), ''),
           e.device_name, e.method, coalesce(a.full_name, ''), e.ip, e.user_agent
    from public.credential_events e
    left join public.profiles u on u.id = e.user_id
    left join public.profiles a on a.id = e.about_user_id
    left join public.site_credentials c on c.id = e.credential_id
    left join public.properties p on p.id = e.property_id
    where (p_property is null or e.property_id = p_property) and (p_user is null or e.user_id = p_user)
    order by e.at desc, e.id desc
    limit least(greatest(coalesce(p_limit, 200), 1), 1000);
end $$;
revoke all on function public.vault_events(uuid, uuid, int) from public, anon;
grant execute on function public.vault_events(uuid, uuid, int) to authenticated;

-- For a person leaving: the logins they revealed or copied in the last 90 days, and whether each has been changed
-- since (saved with a new value by someone else, or marked changed for them).
create function public.vault_revealed_by(p_user uuid)
returns table (credential_id uuid, login_name text, property_id uuid, site text, last_revealed timestamptz, changed_since boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_office() then raise exception 'only the office reads vault activity' using errcode = '42501'; end if;
  return query
    with r as (
      select e.credential_id as cid, max(e.at) as last_at from public.credential_events e
      where e.user_id = p_user and e.action in ('reveal', 'copy') and e.credential_id is not null
        and e.at > now() - interval '90 days'
      group by e.credential_id)
    select r.cid, c.name, c.property_id,
           coalesce(nullif(p.name, ''), concat_ws(', ', nullif(p.street1, ''), nullif(p.city, '')), ''), r.last_at,
           exists (select 1 from public.credential_events x where x.credential_id = r.cid and x.at > r.last_at
                   and ((x.action = 'update' and x.user_id <> p_user) or (x.action = 'mark_changed' and x.about_user_id = p_user)))
    from r join public.site_credentials c on c.id = r.cid
    left join public.properties p on p.id = c.property_id
    where c.deleted_at is null
    order by r.last_at desc;
end $$;
revoke all on function public.vault_revealed_by(uuid) from public, anon;
grant execute on function public.vault_revealed_by(uuid) to authenticated;
