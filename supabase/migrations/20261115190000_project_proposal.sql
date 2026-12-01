-- Stage 3b: one proposal for a whole project. The link lives on the project's own version; sending it locks every open phase.

create function public.publish_project_proposal(p_project_id uuid, p_phase_ids uuid[], p_token text, p_snapshot jsonb) returns void
language plpgsql security invoker set search_path = '' as $$
declare
  v_project public.estimates;
  v_locked boolean;
begin
  if not private.is_office() then raise exception 'office only' using errcode = '42501'; end if;
  if p_token is null or length(p_token) < 40 then raise exception 'token is too short'; end if;
  -- lock order: the project row before any phase row
  select * into v_project from public.estimates where id = p_project_id for update;
  if not found or not v_project.is_project then raise exception 'project not found'; end if;
  select locked_at is not null into v_locked from public.estimate_versions where id = v_project.current_version_id;
  if v_locked then raise exception 'cannot publish a locked version'; end if;
  -- open phases: as accept_project_to_jobs reads them
  if not exists (select 1 from public.estimates where parent_estimate_id = p_project_id
                 and status in ('draft', 'sent', 'viewed')) then
    raise exception 'project has no open phase';
  end if;
  -- the snapshot was built from exactly this list
  if exists (
    with given as (select unnest(p_phase_ids) as id),
         open as (select id from public.estimates where parent_estimate_id = p_project_id
                  and status in ('draft', 'sent', 'viewed'))
    (select id from given except select id from open) union all (select id from open except select id from given)
  ) then
    raise exception 'phases do not match the project''s open phases';
  end if;
  if exists (select 1 from public.estimates where parent_estimate_id = p_project_id
             and status in ('draft', 'sent', 'viewed') and customer_id <> v_project.customer_id) then
    raise exception 'a phase has a different customer from the project';
  end if;

  update public.proposals set token = p_token, snapshot = p_snapshot, sent_at = now() where version_id = v_project.current_version_id;
  if not found then raise exception 'proposal not found'; end if;
  update public.estimate_versions set locked_at = now() where id = v_project.current_version_id;
  -- a phase already locked (sent on its own earlier) is included as it stands
  update public.estimate_versions v set locked_at = now()
    from public.estimates e
    where e.parent_estimate_id = p_project_id and e.status in ('draft', 'sent', 'viewed')
      and v.id = e.current_version_id and v.locked_at is null;
  update public.estimates set status = 'sent'
    where parent_estimate_id = p_project_id and status = 'draft';
  update public.estimates set status = 'sent' where id = p_project_id;
end $$;
revoke execute on function public.publish_project_proposal(uuid, uuid[], text, jsonb) from public, anon;
grant execute on function public.publish_project_proposal(uuid, uuid[], text, jsonb) to authenticated;

-- Revising a phase whose project has a link out revises the project first (the lock order), so the old project link
-- reads as superseded. Otherwise unchanged from 20261114090500_proposal_options.sql.
create or replace function public.revise_estimate(p_estimate_id uuid) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  v_current public.estimate_versions;
  v_new uuid;
  v_project uuid;
begin
  if not private.is_office() then raise exception 'office only' using errcode = '42501'; end if;
  -- a phase's parent never changes, so it is read unlocked
  select parent_estimate_id into v_project from public.estimates where id = p_estimate_id;
  if v_project is not null and exists (select 1 from public.estimates where id = v_project and status in ('sent', 'viewed')) then
    perform public.revise_estimate(v_project);
  end if;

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
