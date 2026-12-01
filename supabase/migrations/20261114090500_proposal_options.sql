-- The show/hide switches of a draft proposal, saved over its price_display preset (see lib/proposal.ts resolveShow).
-- Sent proposals are not touched: their snapshot is what renders, and one without switches reads as its price_display.
alter table public.proposals add column options jsonb not null default '{}' check (jsonb_typeof(options) = 'object');

-- Revise also carries the switches to the new version. Otherwise unchanged from 20261114050000_proposals.sql.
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
  insert into public.proposals (version_id, price_display, options, scope, inclusions, exclusions, terms)
    select v_new, price_display, options, scope, inclusions, exclusions, terms from public.proposals where version_id = v_current.id;
  update public.estimates
    set current_version_id = v_new, status = 'draft', accepted_alternate_ids = '{}', accepted_at = null
    where id = p_estimate_id;
  return v_new;
end $$;
