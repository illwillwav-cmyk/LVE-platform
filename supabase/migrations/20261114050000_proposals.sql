create type public.price_display as enum ('lump_sum', 'by_section', 'itemised');

-- One proposal per version. `snapshot` is everything a customer can ever receive: sell prices only, built once at send time.
create table public.proposals (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  version_id uuid not null unique references public.estimate_versions on delete cascade,
  price_display public.price_display not null default 'lump_sum',
  scope text not null default '',
  inclusions text not null default '',
  exclusions text not null default '',
  terms text not null default '',
  token text null unique,
  snapshot jsonb null,
  sent_at timestamptz null,
  first_viewed_at timestamptz null,
  view_count int not null default 0
);

-- office-only; like every row hanging off a version, writable only while that version is unlocked, so a sent proposal is frozen
alter table public.proposals enable row level security;
create policy proposals_select on public.proposals for select to authenticated using (private.is_office());
create policy proposals_insert on public.proposals for insert to authenticated with check (private.version_editable(version_id));
create policy proposals_update on public.proposals for update to authenticated
  using (private.version_editable(version_id)) with check (private.version_editable(version_id));

-- R10
revoke all on public.proposals from anon, authenticated;
grant select, insert, update on public.proposals to authenticated;

-- Sending: store the snapshot and token, lock the version, mark the estimate Sent, in one transaction.
-- Only the current, unlocked version can be sent, so a version locked by a hand acceptance never is.
create function public.publish_proposal(p_version_id uuid, p_token text, p_snapshot jsonb) returns void
language plpgsql security invoker set search_path = '' as $$
declare
  v_estimate uuid;
  v_locked boolean;
begin
  if not private.is_office() then raise exception 'office only' using errcode = '42501'; end if;
  if p_token is null or length(p_token) < 40 then raise exception 'token is too short'; end if;
  -- the estimate row lock serialises this with accept_estimate
  select e.id, v.locked_at is not null into v_estimate, v_locked
    from public.estimates e join public.estimate_versions v on v.id = e.current_version_id
    where v.id = p_version_id and not e.is_template
    for update of e;
  if not found then raise exception 'not the current version of an estimate'; end if;
  if v_locked then raise exception 'cannot publish a locked version'; end if;

  update public.proposals set token = p_token, snapshot = p_snapshot, sent_at = now() where version_id = p_version_id;
  if not found then raise exception 'proposal not found'; end if;
  update public.estimate_versions set locked_at = now() where id = p_version_id;
  -- An unlocked current version is never Accepted (estimates_guard), so this only clears leftovers; the trigger allows it.
  update public.estimates set status = 'sent', accepted_at = null, accepted_alternate_ids = '{}' where id = v_estimate;
end $$;
revoke execute on function public.publish_proposal(uuid, text, jsonb) from public, anon;
grant execute on function public.publish_proposal(uuid, text, jsonb) to authenticated;

-- The only two security-definer functions in public: they let a customer with the link, who is not logged in,
-- read the stored snapshot and record a view. Neither returns or reads any cost-bearing column.
-- Both match only a published link (sent_at set, version locked), so whatever the public can reach is frozen;
-- a token an office user writes straight onto an unlocked version is never served.
create function public.get_proposal_by_token(p_token text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'snapshot', p.snapshot,
    'superseded', not exists (select 1 from public.estimates e where e.current_version_id = p.version_id))
  from public.proposals p
  where p.token = p_token and p.sent_at is not null
    and exists (select 1 from public.estimate_versions v where v.id = p.version_id and v.locked_at is not null)
$$;

create function public.mark_proposal_viewed(p_token text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_version uuid;
begin
  update public.proposals set view_count = view_count + 1, first_viewed_at = coalesce(first_viewed_at, now())
    where token = p_token and sent_at is not null
      and exists (select 1 from public.estimate_versions v where v.id = version_id and v.locked_at is not null)
    returning version_id into v_version;
  if v_version is null then return; end if;
  -- a view only ever moves Sent to Viewed, and only on the current version
  update public.estimates set status = 'viewed' where current_version_id = v_version and status = 'sent';
end $$;

revoke execute on function public.get_proposal_by_token(text), public.mark_proposal_viewed(text) from public;
grant execute on function public.get_proposal_by_token(text), public.mark_proposal_viewed(text) to anon, authenticated;

-- Revise now carries the proposal wording and price display to the new version (never the token or snapshot).
create or replace function public.revise_estimate(p_estimate_id uuid) returns uuid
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
  insert into public.proposals (version_id, price_display, scope, inclusions, exclusions, terms)
    select v_new, price_display, scope, inclusions, exclusions, terms from public.proposals where version_id = v_current.id;
  update public.estimates
    set current_version_id = v_new, status = 'draft', accepted_alternate_ids = '{}', accepted_at = null
    where id = p_estimate_id;
  return v_new;
end $$;
