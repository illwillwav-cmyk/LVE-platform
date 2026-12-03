-- Credential vault, fixes from the security review of f87f5af (AGENTS.md 4s).

-- New audit actions: every password attempt (counted under a lock before Supabase is asked), a change that really
-- changed the password (update_secret; plain update = other fields only), and loading a site's logins or Review notes.
alter table public.credential_events drop constraint credential_events_action_check;
alter table public.credential_events add constraint credential_events_action_check check (action in (
  'reveal', 'copy', 'create', 'update', 'update_secret', 'delete', 'move_from_note', 'dismiss_note', 'mark_changed',
  'device_added', 'device_removed', 'unlock', 'password_check', 'password_failed', 'password_attempt', 'list_logins', 'review_notes'));

-- Append-only log (review 8). Deleting a passkey or a login must not touch old rows, so those two references are plain
-- ids now (the device name is copied onto each row anyway).
alter table public.credential_events drop constraint credential_events_passkey_id_fkey;
alter table public.credential_events drop constraint credential_events_credential_id_fkey;
alter table public.credential_events add constraint credential_events_credential_id_fkey
  foreign key (credential_id) references public.site_credentials;   -- logins are only ever soft-deleted
create function private.credential_events_append_only() returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'the vault activity log cannot be changed or deleted' using errcode = '42501';
end $$;
revoke execute on function private.credential_events_append_only() from public, anon, authenticated;
create trigger credential_events_no_change before update or delete on public.credential_events
  for each row execute function private.credential_events_append_only();
create trigger credential_events_no_truncate before truncate on public.credential_events
  for each statement execute function private.credential_events_append_only();
revoke update, delete, truncate on public.credential_events from service_role;

-- One-time challenge ids (review 9): a challenge cookie works once even if it is replayed within its 5 minutes.
create table public.vault_used_tokens (
  jti text primary key check (length(jti) between 16 and 64),
  expires_at timestamptz not null
);
alter table public.vault_used_tokens enable row level security;
revoke all on public.vault_used_tokens from public, anon, authenticated;
grant select, insert, delete on public.vault_used_tokens to service_role;

-- Lines moved out of a Jobber note (review 5): a keyed hash of each line (made in the server route; the key is not in
-- the database), by the note's Jobber id, so the Jobber import route takes them out of Jobber's text before it is
-- written, every time Jobber sends the old text back.
create table public.vault_note_strips (
  id uuid primary key default gen_random_uuid(),
  jobber_id text not null references public.jobber_notes (jobber_id) on delete cascade,
  line_mac text not null check (line_mac ~ '^[0-9a-f]{64}$'),
  created_by uuid not null references public.profiles,
  created_at timestamptz not null default now(),
  unique (jobber_id, line_mac)
);
alter table public.vault_note_strips enable row level security;
revoke all on public.vault_note_strips from public, anon, authenticated;
grant select, insert, delete on public.vault_note_strips to service_role;

-- Re-review: every Face ID / fingerprint device added tells the office (the bell; detail = the device kind, e.g.
-- iphone). Server route only; the notice's actor is the person who added it (stamp_actor reads these claims).
alter type public.notification_kind add value 'vault_device_added';
create function public.vault_notify_device_added(p_user uuid, p_detail text) returns int
language plpgsql security invoker set search_path = '' as $$
declare
  v_count int;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'service_role')::text, true);
  insert into public.notifications (recipient_id, kind, detail)
    select p.id, 'vault_device_added', p_detail from public.profiles p where p.role = 'office' and p.id <> p_user;
  get diagnostics v_count = row_count;
  return v_count;
end $$;
revoke all on function public.vault_notify_device_added(uuid, text) from public, anon, authenticated;
grant execute on function public.vault_notify_device_added(uuid, text) to service_role;

-- The password fallback on a device of someone who has Face ID / fingerprint set up: off unless the office allows it.
alter table public.company_settings add column vault_allow_password boolean not null default false;

-- Server route only (reviews 1, 2): counts and writes the audit row under a per-person lock, so parallel requests
-- can't all pass the count. Returns false (and writes nothing) when the person is at the limit.
create function public.vault_gate(
  p_user uuid, p_action text, p_count_actions text[], p_limit int, p_credential uuid, p_property uuid,
  p_passkey uuid, p_device_name text, p_method text, p_ip text, p_user_agent text
) returns boolean language plpgsql security invoker set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtext('lve-vault:' || p_user::text));
  if (select count(*) from public.credential_events
      where user_id = p_user and action = any(p_count_actions) and at > clock_timestamp() - interval '10 minutes') >= p_limit then
    return false;
  end if;
  insert into public.credential_events (at, user_id, action, credential_id, property_id, passkey_id, device_name, method, ip, user_agent)
    values (clock_timestamp(), p_user, p_action, p_credential, p_property, p_passkey, coalesce(p_device_name, ''), p_method,
            coalesce(p_ip, ''), coalesce(p_user_agent, ''));
  return true;
end $$;
revoke all on function public.vault_gate(uuid, text, text[], int, uuid, uuid, uuid, text, text, text, text) from public, anon, authenticated;
grant execute on function public.vault_gate(uuid, text, text[], int, uuid, uuid, uuid, text, text, text, text) to service_role;

-- Review 4: a save says whether the password really changed (compared in the route, which can decrypt).
drop function public.vault_move_note(text, uuid, text, text, text, bytea, bytea, text, uuid, uuid, uuid, text, text, text, text, bytea, bytea, bytea, bytea, text, uuid, text, text, text, text);
drop function public.vault_save_login(uuid, uuid, uuid, uuid, text, text, text, text, bytea, bytea, bytea, bytea, text, uuid, text, text, text, text, text);
create function public.vault_save_login(
  p_id uuid, p_actor uuid, p_property uuid, p_device uuid, p_kind text, p_name text, p_username text, p_url text,
  p_secret bytea, p_secret_nonce bytea, p_notes bytea, p_notes_nonce bytea, p_key_id text,
  p_passkey uuid, p_method text, p_device_name text, p_ip text, p_user_agent text, p_action text default null,
  p_secret_changed boolean default true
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
    values (p_actor, coalesce(p_action, case when v_old.id is null then 'create' when p_secret_changed then 'update_secret' else 'update' end),
            p_id, p_property, p_passkey, p_device_name, p_method, p_ip, p_user_agent);
  delete from public.site_credential_versions where changed_at < now() - interval '90 days';
  update public.vault_note_reviews set original_ciphertext = null, original_nonce = null, key_id = null
    where original_ciphertext is not null and reviewed_at < now() - interval '90 days';
  return p_id;
end $$;
revoke all on function public.vault_save_login(uuid, uuid, uuid, uuid, text, text, text, text, bytea, bytea, bytea, bytea, text, uuid, text, text, text, text, text, boolean)
  from public, anon, authenticated;
grant execute on function public.vault_save_login(uuid, uuid, uuid, uuid, text, text, text, text, bytea, bytea, bytea, bytea, text, uuid, text, text, text, text, text, boolean)
  to service_role;

-- Review 5: a move out of a Jobber note also records the moved lines' keyed hashes.
create function public.vault_move_note(
  p_note_kind text, p_note_id uuid, p_old_body text, p_new_body text, p_body_mac text,
  p_original bytea, p_original_nonce bytea, p_original_key_id text,
  p_id uuid, p_actor uuid, p_property uuid, p_kind text, p_name text, p_username text, p_url text,
  p_secret bytea, p_secret_nonce bytea, p_notes bytea, p_notes_nonce bytea, p_key_id text,
  p_passkey uuid, p_method text, p_device_name text, p_ip text, p_user_agent text, p_line_macs text[] default '{}'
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
    insert into public.vault_note_strips (jobber_id, line_mac, created_by)
      select n.jobber_id, m, p_actor from public.jobber_notes n, unnest(coalesce(p_line_macs, '{}')) m
      where n.id = p_note_id
      on conflict (jobber_id, line_mac) do nothing;
  end if;
  insert into public.vault_note_reviews (note_kind, note_id, status, body_mac, original_ciphertext, original_nonce, key_id,
                                         credential_id, reviewed_by)
    values (p_note_kind, p_note_id, 'moved', p_body_mac, p_original, p_original_nonce, p_original_key_id, p_id, p_actor);
  return p_id;
end $$;
revoke all on function public.vault_move_note(text, uuid, text, text, text, bytea, bytea, text, uuid, uuid, uuid, text, text, text, text, bytea, bytea, bytea, bytea, text, uuid, text, text, text, text, text[])
  from public, anon, authenticated;
grant execute on function public.vault_move_note(text, uuid, text, text, text, bytea, bytea, text, uuid, uuid, uuid, text, text, text, text, bytea, bytea, bytea, bytea, text, uuid, text, text, text, text, text[])
  to service_role;

-- Review 7: filter by action and page back by id.
drop function public.vault_events(uuid, uuid, int);
create function public.vault_events(p_property uuid default null, p_user uuid default null, p_limit int default 200,
                                    p_action text default null, p_before_id bigint default null)
returns table (id bigint, at timestamptz, user_id uuid, user_name text, action text, credential_id uuid, login_name text,
               property_id uuid, site text, device_name text, method text, about_name text, ip text, user_agent text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_office() then raise exception 'only the office reads vault activity' using errcode = '42501'; end if;
  return query
    select e.id, e.at, e.user_id, coalesce(u.full_name, ''), e.action, e.credential_id, coalesce(c.name, ''), e.property_id,
           coalesce(nullif(p.name, ''), concat_ws(', ', nullif(p.street1, ''), nullif(p.city, '')), ''),
           e.device_name, e.method, coalesce(a.full_name, ''), e.ip, e.user_agent
    from public.credential_events e
    left join public.profiles u on u.id = e.user_id
    left join public.profiles a on a.id = e.about_user_id
    left join public.site_credentials c on c.id = e.credential_id
    left join public.properties p on p.id = e.property_id
    where (p_property is null or e.property_id = p_property) and (p_user is null or e.user_id = p_user)
      and (p_action is null or e.action = p_action) and (p_before_id is null or e.id < p_before_id)
    order by e.id desc
    limit least(greatest(coalesce(p_limit, 200), 1), 1000);
end $$;
revoke all on function public.vault_events(uuid, uuid, int, text, bigint) from public, anon;
grant execute on function public.vault_events(uuid, uuid, int, text, bigint) to authenticated;

-- Review 4: what a leaver knows = logins they revealed, copied, added, moved in or set a new password on in 90 days
-- (deleted ones too: the device may still take that password). Changed since = someone else set a new password, or
-- the office marked it changed for them.
drop function public.vault_revealed_by(uuid);
create function public.vault_revealed_by(p_user uuid)
returns table (credential_id uuid, login_name text, property_id uuid, site text, last_revealed timestamptz,
               changed_since boolean, deleted boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_office() then raise exception 'only the office reads vault activity' using errcode = '42501'; end if;
  return query
    with r as (
      select e.credential_id as cid, max(e.at) as last_at from public.credential_events e
      where e.user_id = p_user and e.action in ('reveal', 'copy', 'create', 'update_secret', 'move_from_note')
        and e.credential_id is not null and e.at > now() - interval '90 days'
      group by e.credential_id)
    select r.cid, c.name, c.property_id,
           coalesce(nullif(p.name, ''), concat_ws(', ', nullif(p.street1, ''), nullif(p.city, '')), ''), r.last_at,
           exists (select 1 from public.credential_events x where x.credential_id = r.cid and x.at > r.last_at
                   and ((x.action = 'update_secret' and x.user_id <> p_user) or (x.action = 'mark_changed' and x.about_user_id = p_user))),
           c.deleted_at is not null
    from r join public.site_credentials c on c.id = r.cid
    left join public.properties p on p.id = c.property_id
    order by r.last_at desc;
end $$;
revoke all on function public.vault_revealed_by(uuid) from public, anon;
grant execute on function public.vault_revealed_by(uuid) to authenticated;

-- Final review: no browser may post a "new vault device" bell, not even office or supervisors under their own name.
-- Compared as text: the enum value is added in this same migration and cannot be cast to yet.
create policy notifications_no_vault_notice on public.notifications as restrictive for insert to authenticated
  with check (kind::text <> 'vault_device_added');
