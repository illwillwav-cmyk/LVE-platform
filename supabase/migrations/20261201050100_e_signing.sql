-- E-signing proposals (spec 2026-12-01-lve-e-signing-design.md). A customer with the link signs the proposal as sent;
-- signing records who, when, from where and which alternates, and tells the office. It never accepts the quote.

-- One signature per proposal (a proposal is one version), written only by public.sign_proposal. Office reads; nobody writes.
create table public.proposal_signatures (
  id uuid primary key default gen_random_uuid(),
  proposal_id uuid not null unique references public.proposals on delete cascade,
  proposal_number text not null,                          -- the snapshot's "E-1001 v1", as the customer saw it
  signer_name text not null check (btrim(signer_name) <> '' and length(signer_name) <= 200),
  signer_title text not null default '' check (length(signer_title) <= 200),
  signer_company text not null default '' check (length(signer_company) <= 200),
  signature_path text null,                               -- PNG in the proposal-signatures bucket; null when typed
  signed_pdf_path text not null,                          -- the signed copy, rendered once at signing, in the same bucket
  typed boolean not null default false,
  accepted_alternate_ids uuid[] not null default '{}',
  ip text not null default '' check (length(ip) <= 100),
  user_agent text not null default '' check (length(user_agent) <= 1000),
  snapshot_sha256 text not null check (snapshot_sha256 ~ '^[0-9a-f]{64}$'),
  signed_at timestamptz not null default now(),
  constraint proposal_signatures_drawn_or_typed check (typed = (signature_path is null))
);
alter table public.proposal_signatures enable row level security;
create policy proposal_signatures_select on public.proposal_signatures for select to authenticated using (private.is_office());
revoke all on public.proposal_signatures from anon, authenticated;   -- R10
grant select on public.proposal_signatures to authenticated;          -- no insert, update or delete for anyone

-- Drawn signatures and signed copies. Written by the signing route with the secret key (which caps a signature at
-- 500 KB itself); the office reads them.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('proposal-signatures', 'proposal-signatures', false, 10485760, array['image/png', 'application/pdf']);
create policy proposal_signatures_objects_read on storage.objects for select to authenticated
  using (bucket_id = 'proposal-signatures' and private.is_office());

-- "Signed by customer" in the bell: a notice to each office user, linking the signature.
-- The signer is not a user, so such a notice has no actor.
alter type public.notification_kind add value 'proposal_signed';
alter table public.notifications alter column actor_id drop not null,
  add column proposal_signature_id uuid null references public.proposal_signatures on delete cascade;
create or replace function public.unread_notification_count() returns int
language sql stable security invoker set search_path = '' as $$
  select count(*)::int from public.notifications n
  where n.actor_id is distinct from auth.uid() and n.created_at > now() - interval '90 days'
    and not exists (select 1 from public.notification_reads r where r.notification_id = n.id and r.user_id = auth.uid())
$$;

-- Signing. Definer because the signer is anonymous, but executable only by the service role: the server route that
-- calls it reads the IP and device from the request itself, so a browser can never supply them. Checks everything:
-- the link is a published one on the current version of an open (Sent or Viewed) estimate that is not a project,
-- not yet signed; every alternate is one this proposal shows; the signature image is stored under this proposal.
-- The hash is of the snapshot exactly as stored (its jsonb text), taken in the same transaction.
-- The route renders the signed copy before it calls this (so a signature that can't be drawn signs nothing) and
-- stores it under this proposal: it must be there, and carry the hash and time this row records.
create function public.sign_proposal(p_token text, p_signer_name text, p_signer_title text, p_signer_company text,
  p_alternate_ids uuid[], p_typed boolean, p_signature_path text, p_ip text, p_user_agent text,
  p_signed_at timestamptz, p_snapshot_sha256 text, p_signed_pdf_path text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_proposal public.proposals;
  v_estimate public.estimates;
  v_id uuid;
  v_sha text;
begin
  if p_token is null or length(p_token) < 40 then raise exception 'proposal not found'; end if;
  select p.* into v_proposal from public.proposals p
    where p.token = p_token and p.sent_at is not null
      and exists (select 1 from public.estimate_versions v where v.id = p.version_id and v.locked_at is not null);
  if not found then raise exception 'proposal not found'; end if;
  -- the estimate row lock serialises this with Revise, Accept and the status menu
  select e.* into v_estimate from public.estimates e join public.estimate_versions v on v.estimate_id = e.id
    where v.id = v_proposal.version_id for update of e;
  if v_estimate.current_version_id is distinct from v_proposal.version_id then raise exception 'proposal was revised'; end if;
  if v_estimate.is_project then raise exception 'a project proposal is not signed online'; end if;
  if v_estimate.status not in ('sent', 'viewed') then raise exception 'proposal is not open'; end if;
  if exists (select 1 from public.proposal_signatures where proposal_id = v_proposal.id) then
    raise exception 'proposal is already signed';
  end if;

  if p_signer_name is null or btrim(p_signer_name) = '' then raise exception 'name is required'; end if;
  if length(p_signer_name) > 200 or length(coalesce(p_signer_title, '')) > 200 or length(coalesce(p_signer_company, '')) > 200
     or length(coalesce(p_ip, '')) > 100 or length(coalesce(p_user_agent, '')) > 1000
     or cardinality(coalesce(p_alternate_ids, '{}')) > 100 then
    raise exception 'too long';
  end if;
  if exists (
    select 1 from unnest(coalesce(p_alternate_ids, '{}')) a(id)
    where not exists (select 1 from public.estimate_sections s where s.id = a.id and s.version_id = v_proposal.version_id and s.is_alternate)
       or not exists (select 1 from jsonb_array_elements(v_proposal.snapshot -> 'alternates') x where x ->> 'id' = a.id::text)
  ) then
    raise exception 'not an alternate of this proposal';
  end if;
  if p_typed is null or p_typed <> (p_signature_path is null) then raise exception 'signature is required'; end if;
  if not p_typed and not exists (select 1 from storage.objects o where o.bucket_id = 'proposal-signatures' and o.name = p_signature_path
                                   and split_part(p_signature_path, '/', 1) = v_proposal.id::text) then
    raise exception 'signature is required';
  end if;
  if p_signed_pdf_path is not distinct from p_signature_path
     or not exists (select 1 from storage.objects o where o.bucket_id = 'proposal-signatures' and o.name = p_signed_pdf_path
                      and split_part(p_signed_pdf_path, '/', 1) = v_proposal.id::text) then
    raise exception 'the signed copy is not stored';
  end if;
  v_sha := encode(sha256(convert_to(v_proposal.snapshot::text, 'UTF8')), 'hex');
  -- the copy was rendered moments ago, by this route, from this snapshot
  if p_snapshot_sha256 is distinct from v_sha or p_signed_at is null
     or p_signed_at not between now() - interval '5 minutes' and now() + interval '1 minute' then
    raise exception 'the signed copy does not match the proposal';
  end if;

  insert into public.proposal_signatures (proposal_id, proposal_number, signer_name, signer_title, signer_company,
      signature_path, signed_pdf_path, typed, accepted_alternate_ids, ip, user_agent, snapshot_sha256, signed_at)
    values (v_proposal.id, coalesce(v_proposal.snapshot ->> 'number', ''), btrim(p_signer_name), btrim(coalesce(p_signer_title, '')),
      btrim(coalesce(p_signer_company, '')), p_signature_path, p_signed_pdf_path, p_typed,
      (select coalesce(array_agg(distinct a), '{}') from unnest(coalesce(p_alternate_ids, '{}')) a),
      coalesce(p_ip, ''), coalesce(p_user_agent, ''), v_sha, p_signed_at)
    returning id into v_id;
  insert into public.notifications (recipient_id, kind, proposal_signature_id)
    select p.id, 'proposal_signed', v_id from public.profiles p
    where p.role = 'office';
  return v_id;
end $$;
revoke all on function public.sign_proposal(text, text, text, text, uuid[], boolean, text, text, text, timestamptz, text, text) from public, anon, authenticated;
grant execute on function public.sign_proposal(text, text, text, text, uuid[], boolean, text, text, text, timestamptz, text, text) to service_role;
